// The sparky API: readings in D1, uploaded files in R2. index.ts verifies the Access token before
// any of this runs, so every handler here is reached by a signed-in person only.

export type D1Statement = {
  bind(...values: unknown[]): D1Statement
  run(): Promise<unknown>
  all<Row>(): Promise<{ results: Row[] }>
}

export type D1Database = {
  prepare(sql: string): D1Statement
  batch(statements: D1Statement[]): Promise<unknown>
}

export type FileBucket = {
  get(key: string): Promise<{ body: ReadableStream } | null>
  put(key: string, value: ArrayBuffer): Promise<unknown>
  delete?(key: string): Promise<unknown>
}

export type ApiEnv = {
  DB?: D1Database
  DATA: FileBucket
}

import { mergeReadings } from '../src/domain/ingest.ts'
import { columnsOf, deleteBill, handleUpload, ingestedData, listUploads, UPSERT_WINNER } from './uploads.ts'

const MAX_JSON_BYTES = 64 * 1024
const MAX_FILE_BYTES = 25 * 1024 * 1024
const MAX_READINGS_PER_READ = 5000
const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/
const ISO_WITH_OFFSET_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/
const CHANNEL_PATTERN = /^(rest|c1|c2|c3)$/ // the channels the app shows; anything else would be stored and never seen

const respond = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'cache-control': 'private, no-store', ...headers } })

const refuse = (error: string, status: number, detail: string) => respond({ error, detail }, status)

// Stored and compared as UTC ISO text, so a range query orders the rows in time.
function normaliseTime(value: unknown): string | null {
  if (typeof value !== 'string' || !ISO_WITH_OFFSET_PATTERN.test(value)) return null
  const milliseconds = Date.parse(value)
  return Number.isNaN(milliseconds) ? null : new Date(milliseconds).toISOString()
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > MAX_JSON_BYTES) return null
  const text = await request.text()
  if (new TextEncoder().encode(text).byteLength > MAX_JSON_BYTES) return null
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function fromAnotherSite(request: Request, url: URL): boolean {
  const origin = request.headers.get('origin')
  if (origin !== null) {
    if (origin === 'null') return true
    try {
      if (new URL(origin).origin !== url.origin) return true
    } catch {
      return true
    }
  }
  return request.headers.get('sec-fetch-site') === 'cross-site'
}

async function postReading(request: Request, db: D1Database): Promise<Response> {
  const body = await readJson(request)
  if (body === null) return refuse('bad_body', 400, 'Send a JSON object with channel, at and kwh.')
  const at = normaliseTime(body.at)
  const channel = typeof body.channel === 'string' && CHANNEL_PATTERN.test(body.channel) ? body.channel : null
  const kwh = body.kwh
  if (at === null || channel === null || typeof kwh !== 'number' || !Number.isFinite(kwh) || kwh < 0) {
    return refuse('bad_reading', 400, 'A reading needs a channel, a time with a timezone offset, and a kWh value of zero or more.')
  }
  // A reading above a complete hourly total cannot be shown: the total settles its quarters, so refuse it. A
  // part-finished hour is only a lower bound.
  const hourStart = new Date(Math.floor(Date.parse(at) / 3_600_000) * 3_600_000).toISOString()
  const { results: hourly } = await db
    .prepare('SELECT kwh FROM readings WHERE channel = ? AND at = ? AND seconds = 3600 AND source_partial = 0 LIMIT 1')
    .bind(channel, hourStart)
    .all<{ kwh: number }>()
  if (hourly[0] !== undefined && kwh > hourly[0].kwh) {
    return refuse('above_hour_total', 409, `That reading is more than the hour's total of ${hourly[0].kwh.toFixed(2)} kWh on this channel, so it was not kept. Check the reading.`)
  }
  // A posted reading is a complete interval that ends where it ends, so a later export can correct it.
  const end = new Date(Date.parse(at) + 900_000).toISOString()
  const { results } = await db
    .prepare(
      `INSERT INTO readings (channel, at, kwh, seconds, source_sha, source_end, source_partial, source_total)
       VALUES (?, ?, ?, 900, 'post', ?, 0, ?) ${UPSERT_WINNER} RETURNING at`,
    )
    .bind(channel, at, kwh, end, kwh)
    .all<{ at: string }>()
  if (results.length === 0) return refuse('superseded', 409, 'A newer export already holds this reading, so it was not changed.')
  return respond({ ok: true }, 201)
}

async function getReadings(url: URL, db: D1Database): Promise<Response> {
  const channel = url.searchParams.get('channel')
  const from = normaliseTime(url.searchParams.get('from'))
  const to = normaliseTime(url.searchParams.get('to'))
  if (channel === null || channel === '' || from === null || to === null || from >= to) {
    return refuse('bad_window', 400, 'Give a channel and a from and to time with timezone offsets, with from before to.')
  }
  if (!CHANNEL_PATTERN.test(channel)) return respond({ readings: [] }, 200)
  // Whole hours are read, so an hourly total and its quarter rows are settled together before the window is cut.
  const hourMs = 3_600_000
  const firstHour = new Date(Math.floor(Date.parse(from) / hourMs) * hourMs).toISOString()
  const afterLastHour = new Date(Math.ceil(Date.parse(to) / hourMs) * hourMs).toISOString()
  const { results } = await db
    .prepare(
      'SELECT channel, at, kwh, seconds, source_end, source_partial FROM readings WHERE channel = ? AND at >= ? AND at < ? ORDER BY at LIMIT ?',
    )
    .bind(channel, firstHour, afterLastHour, MAX_READINGS_PER_READ)
    .all<{ channel: string; at: string; kwh: number; seconds: number; source_end: string; source_partial: number }>()
  const merged = mergeReadings({ t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } }, columnsOf(results))
  const values = merged.kwh[channel as 'rest' | 'c1' | 'c2' | 'c3']
  const readings = merged.t
    .map((t, index) => ({ channel, at: new Date(t * 1000).toISOString(), kwh: values[index]! }))
    .filter((row) => row.at >= from && row.at < to)
  return respond({ readings }, 200)
}

async function putFile(name: string, request: Request, bucket: FileBucket): Promise<Response> {
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > MAX_FILE_BYTES) return refuse('too_large', 413, 'The file is over 25 MiB. Split it into smaller files and try again.')
  const bytes = await request.arrayBuffer()
  if (bytes.byteLength > MAX_FILE_BYTES) return refuse('too_large', 413, 'The file is over 25 MiB. Split it into smaller files and try again.')
  await bucket.put(`files/${name}`, bytes)
  return respond({ name, bytes: bytes.byteLength }, 201)
}

async function getFile(name: string, bucket: FileBucket): Promise<Response> {
  const object = await bucket.get(`files/${name}`)
  if (object === null) return refuse('not_found', 404, 'That file is not stored here.')
  return new Response(object.body, {
    headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' },
  })
}

// Returns null when the path is not under /api/, so the caller can serve the app instead.
export async function handleApi(request: Request, env: ApiEnv): Promise<Response | null> {
  const url = new URL(request.url)
  if (!url.pathname.startsWith('/api/')) return null
  const method = request.method
  if (method !== 'GET' && method !== 'HEAD' && fromAnotherSite(request, url)) {
    return refuse('cross_origin', 403, 'Sparky refused a request from another site. Open sparky directly and try again.')
  }
  if (env.DB === undefined) {
    return refuse('data_store_not_configured', 503, 'Uploads and readings are not available until the database is set up. Try again later.')
  }

  const { pathname } = url

  if (pathname === '/api/uploads') {
    if (method === 'POST') return handleUpload(request, url, { DB: env.DB, DATA: env.DATA })
    if (method === 'GET') return listUploads(env.DB)
    return refuse('method_not_allowed', 405, 'That action is not supported on uploads.')
  }
  if (pathname === '/api/ingested') {
    if (method === 'GET') return ingestedData(env.DB, url.searchParams.get('after'))
    return refuse('method_not_allowed', 405, 'That action is not supported on ingested readings.')
  }

  if (pathname === '/api/readings') {
    if (method === 'POST') return postReading(request, env.DB)
    if (method === 'GET') return getReadings(url, env.DB)
    return refuse('method_not_allowed', 405, 'That action is not supported on readings.')
  }

  const billMatch = /^\/api\/bills\/([^/]+)$/.exec(pathname)
  if (billMatch !== null) {
    if (method === 'DELETE') return deleteBill(billMatch[1] ?? '', { DB: env.DB, DATA: env.DATA })
    return refuse('method_not_allowed', 405, 'That action is not supported on bills.')
  }

  const fileMatch = /^\/api\/files\/([^/]+)$/.exec(pathname)
  if (fileMatch !== null) {
    let name: string
    try {
      name = decodeURIComponent(fileMatch[1] ?? '')
    } catch {
      return refuse('bad_name', 400, 'The file name is not valid. Rename the file and try again.')
    }
    if (!FILE_NAME_PATTERN.test(name)) return refuse('bad_name', 400, 'The file name is not valid. Rename the file and try again.')
    if (method === 'PUT') return putFile(name, request, env.DATA)
    if (method === 'GET') return getFile(name, env.DATA)
    return refuse('method_not_allowed', 405, 'That action is not supported on files.')
  }

  return refuse('not_found', 404, 'That API path does not exist.')
}
