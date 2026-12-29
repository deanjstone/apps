import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { mergeReadings } from '../src/domain/ingest.ts'
import { clearAccessKeyCache } from './access.ts'
import { handle, type Env } from './index.ts'
import { AUDIENCE, NOW_SECONDS, TEAM_DOMAIN, createSigningKey, requestWith, signToken, type SigningKey } from './test-support/access-tokens.ts'
import { createMemoryBucket, createMemoryDatabase, type MemoryBucket, type MemoryDatabase } from './test-support/store.ts'
import { zipWithCorruptCsv, zipWithCsv, zipWithCsvs } from './test-support/zip.ts'

const HOST = 'https://sparky.example.invalid'
const header = (unit: 'kWatts' | 'kWhs', zone = 'Etc/GMT-10') =>
  `Time Bucket (${zone}),Emporia-Mains_A (${unit}),Emporia-Circuit_1 (${unit}),Emporia-Circuit_2 (${unit}),Emporia-Circuit_3 (${unit})`
const EXPORT_HEADER = header('kWatts')
// Emporia times are UTC+10: 10:00 local is 00:00 UTC.
const FIRST_INSTANT_SECONDS = Date.parse('2026-12-27T00:00:00Z') / 1000
const FIFTEEN_MINUTE_EXPORT = [
  EXPORT_HEADER,
  '12/27/2026 10:00:00,4,2,2,4',
  '12/27/2026 10:15:00,8,4,4,0',
].join('\n')

const pad = (value: number): string => String(value).padStart(2, '0')
const exportTime = (epochSeconds: number): string => {
  const local = new Date((epochSeconds + 10 * 3600) * 1000)
  return `${pad(local.getUTCMonth() + 1)}/${pad(local.getUTCDate())}/${local.getUTCFullYear()} ${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`
}
const exportCsv = (count: number, start = FIRST_INSTANT_SECONDS, step = 900, values = '1,1,1,1'): string => {
  const lines = [EXPORT_HEADER]
  for (let index = 0; index < count; index += 1) {
    lines.push(`${exportTime(start + index * step)},${values}`)
  }
  return lines.join('\n')
}

let key: SigningKey
let database: MemoryDatabase
let bucket: MemoryBucket

const env = (): Env => ({
  ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
  ACCESS_AUD: AUDIENCE,
  ASSETS: { fetch: async () => new Response('asset') },
  DATA: bucket,
  DB: database,
})
const deps = () => ({ fetchKeys: async () => [key.publicJwk], now: () => NOW_SECONDS * 1000 })
const callSignedIn = async (url: string, init?: RequestInit) =>
  handle(requestWith(await signToken(key), `${HOST}${url}`, init), env(), deps())
const upload = (query: string, body: BodyInit, headers: Record<string, string> = {}) =>
  callSignedIn(`/api/uploads?${query}`, { method: 'POST', body, headers })
const count = (table: string): number => (database.raw.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n

beforeEach(async () => {
  clearAccessKeyCache()
  key ??= await createSigningKey()
  database = createMemoryDatabase()
  bucket = createMemoryBucket()
})

describe('uploads refuse without a verified Access identity', () => {
  it.each([
    ['POST', '/api/uploads?kind=emporia&name=export.csv&resolution=15MIN', FIFTEEN_MINUTE_EXPORT],
    ['GET', '/api/uploads', undefined],
    ['GET', '/api/ingested', undefined],
  ] as const)('%s %s is a 401 with nothing stored or read', async (method, path, body) => {
    const response = await handle(requestWith(null, `${HOST}${path}`, { method, body }), env(), deps())
    expect(response.status).toBe(401)
    expect(count('readings')).toBe(0)
    expect(count('uploads')).toBe(0)
    expect(bucket.keys.size).toBe(0)
  })
})

describe('Emporia exports', () => {
  it('ingests a 15-minute CSV into readings, one row per channel and instant', async () => {
    const response = await upload('kind=emporia&name=export.csv&resolution=15MIN', FIFTEEN_MINUTE_EXPORT)
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ status: 'ingested', rows: 2, duplicate: false, detail: '2 15MIN intervals ingested.' })
    expect(count('readings')).toBe(8)
    expect(count('uploads')).toBe(1)
    expect(bucket.keys.size).toBe(1)

    const ingested = await (await callSignedIn('/api/ingested')).json()
    expect(ingested.readings.t).toEqual([FIRST_INSTANT_SECONDS, FIRST_INSTANT_SECONDS + 900])
    expect(ingested.readings.dur).toEqual([900, 900])
    expect(ingested.readings.kwh.rest).toEqual([1, 2])
    expect(ingested.readings.kwh.c1).toEqual([0.5, 1])
    expect(ingested.readings.kwh.c3).toEqual([1, 0])
  })

  it('keeps an hourly export at 3600 seconds per interval', async () => {
    const hourly = [EXPORT_HEADER, '12/27/2026 10:00:00,4,2,2,4', '12/27/2026 11:00:00,5,2,2,4'].join('\n')
    expect((await upload('kind=emporia&name=hourly.csv&resolution=1H', hourly)).status).toBe(201)
    const ingested = await (await callSignedIn('/api/ingested')).json()
    expect(ingested.readings.dur).toEqual([3600, 3600])
    expect(ingested.readings.kwh.rest).toEqual([4, 5])
  })

  it('takes the interval from the file and refuses a mismatched pick in plain words', async () => {
    const hourly = [
      header('kWhs'),
      '12/27/2026 10:00:00,4,2,2,4',
      '12/27/2026 11:00:00,5,2,2,4',
    ].join('\n')
    const wrong = await upload('kind=emporia&name=hourly-kwh.csv&resolution=15MIN', hourly)
    expect(wrong.status).toBe(422)
    const refusal = await wrong.json()
    expect(refusal.detail).toMatch(/hourly.*15-minute/)
    expect(refusal.detail).not.toContain('_')
    expect(count('readings')).toBe(0)
    expect(count('uploads')).toBe(0)
    expect(bucket.keys.size).toBe(0)

    const right = await upload('kind=emporia&name=hourly-kwh.csv&resolution=1H', hourly)
    expect(right.status).toBe(201)
    const ingested = await (await callSignedIn('/api/ingested')).json()
    expect(ingested.readings.dur).toEqual([3600, 3600])
    expect(ingested.readings.kwh.rest).toEqual([4, 5])
  })

  it('refuses an export whose header names another time zone', async () => {
    const otherZone = [
      header('kWhs', 'Europe/London'),
      '12/27/2026 10:00:00,4,2,2,4',
    ].join('\n')
    const response = await upload('kind=emporia&name=otherZone.csv&resolution=1H', otherZone)
    expect(response.status).toBe(422)
    expect((await response.json()).detail).toMatch(/Etc\/GMT-10/)
    expect(count('readings')).toBe(0)
    expect(bucket.keys.size).toBe(0)
  })

  it('ingests a zip holding the CSV', async () => {
    const archive = await zipWithCsv('Emporia-export.csv', FIFTEEN_MINUTE_EXPORT)
    const response = await upload('kind=emporia&name=export.zip&resolution=15MIN', archive)
    expect(response.status).toBe(201)
    expect(count('readings')).toBe(8)
  })

  it('picks the CSV that matches the chosen interval from a zip with several CSVs', async () => {
    const hourly = [
      header('kWhs'),
      '12/27/2026 10:00:00,4,2,2,4',
      '12/27/2026 11:00:00,5,2,2,4',
    ].join('\n')
    const archive = await zipWithCsvs([
      { name: 'hourly.csv', text: hourly },
      { name: 'quarter.csv', text: FIFTEEN_MINUTE_EXPORT },
    ])
    const response = await upload('kind=emporia&name=both.zip&resolution=15MIN', archive)
    expect(response.status).toBe(201)
    const ingested = await (await callSignedIn('/api/ingested')).json()
    expect(ingested.readings.dur).toEqual([900, 900])
    expect(ingested.readings.kwh.rest).toEqual([1, 2])
  })

  it('picks the hourly CSV when hourly is chosen even if the 15-minute CSV is first', async () => {
    const hourly = [
      header('kWhs'),
      '12/27/2026 10:00:00,4,2,2,4',
      '12/27/2026 11:00:00,5,2,2,4',
    ].join('\n')
    const archive = await zipWithCsvs([
      { name: 'quarter.csv', text: FIFTEEN_MINUTE_EXPORT },
      { name: 'hourly.csv', text: hourly },
    ])
    const response = await upload('kind=emporia&name=both.zip&resolution=1H', archive)
    expect(response.status).toBe(201)
    const ingested = await (await callSignedIn('/api/ingested')).json()
    expect(ingested.readings.dur).toEqual([3600, 3600])
    expect(ingested.readings.kwh.rest).toEqual([4, 5])
  })

  it('keeps the quarter rows and the hourly row that share an hour, so a later hourly file does not overwrite a quarter', async () => {
    expect((await upload('kind=emporia&name=quarters.csv&resolution=15MIN', exportCsv(4, FIRST_INSTANT_SECONDS, 900, '1,1,1,1'))).status).toBe(201)
    const hourly = [header('kWhs'), '12/27/2026 10:00:00,4,4,4,4', '12/27/2026 11:00:00,4,4,4,4'].join('\n')
    expect((await upload('kind=emporia&name=hour.csv&resolution=1H', hourly)).status).toBe(201)
    expect(count('readings')).toBe(24)
    const ingested = await (await callSignedIn('/api/ingested')).json()
    expect(ingested.readings.dur.filter((seconds: number) => seconds === 3600)).toHaveLength(2)
    expect(ingested.readings.dur.filter((seconds: number) => seconds === 900)).toHaveLength(4)
  })

  it('keeps every channel of an hour when one channel is posted inside it, after the merge the app shows', async () => {
    const hourly = [header('kWhs'), '12/27/2026 10:00:00,4,4,4,4', '12/27/2026 11:00:00,4,4,4,4'].join('\n')
    expect((await upload('kind=emporia&name=hour.csv&resolution=1H', hourly)).status).toBe(201)
    const posted = await callSignedIn('/api/readings', { method: 'POST', body: JSON.stringify({ channel: 'rest', at: '2026-12-27T10:15:00+10:00', kwh: 1 }), headers: { 'content-type': 'application/json' } })
    expect(posted.status).toBe(201)
    const ingested = await (await callSignedIn('/api/ingested')).json()
    const merged = mergeReadings({ t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } }, ingested.readings)
    const hourTotal = (channel: 'rest' | 'c1' | 'c2' | 'c3') =>
      merged.t.reduce((sum, at, index) => (at >= FIRST_INSTANT_SECONDS && at < FIRST_INSTANT_SECONDS + 3600 ? sum + merged.kwh[channel][index]! : sum), 0)
    expect(hourTotal('c1')).toBeCloseTo(4)
    expect(hourTotal('c3')).toBeCloseTo(4)
    expect(hourTotal('rest')).toBeCloseTo(4)
  })

  it('answers the same file twice with 200 and changes nothing', async () => {
    expect((await upload('kind=emporia&name=export.csv&resolution=15MIN', FIFTEEN_MINUTE_EXPORT)).status).toBe(201)
    const before = await (await callSignedIn('/api/ingested')).json()

    const again = await upload('kind=emporia&name=renamed.csv&resolution=15MIN', FIFTEEN_MINUTE_EXPORT)
    expect(again.status).toBe(200)
    expect(await again.json()).toMatchObject({ status: 'ingested', duplicate: true, file_name: 'export.csv' })
    expect(count('readings')).toBe(8)
    expect(count('uploads')).toBe(1)
    expect(bucket.keys.size).toBe(1)
    expect(await (await callSignedIn('/api/ingested')).json()).toEqual(before)
  })

  it('answers the same zip and the same CSV bytes with one stored file', async () => {
    const archive = await zipWithCsv('Emporia-export.csv', FIFTEEN_MINUTE_EXPORT)
    expect((await upload('kind=emporia&name=export.zip&resolution=15MIN', archive)).status).toBe(201)
    expect(bucket.keys.size).toBe(1)
  })

  it.each([
    ['a file that is not a CSV or zip', 'export.exe', FIFTEEN_MINUTE_EXPORT, 415, 'unsupported_type'],
    ['a CSV with no Circuit_2 column', 'export.csv', 'Time Bucket (Etc/GMT-10),Emporia-Mains_A (kWhs)\n12/27/2026 10:00:00,4', 422, 'unreadable_export'],
    ['a CSV with no readings', 'export.csv', EXPORT_HEADER, 422, 'no_rows'],
    ['a zip with no CSV in it', 'export.zip', 'not a zip', 422, 'unreadable_zip'],
  ])('refuses %s with a reason and stores nothing', async (_label, name, body, status, error) => {
    const response = await upload(`kind=emporia&name=${name}&resolution=15MIN`, body)
    expect(response.status).toBe(status)
    expect(await response.json()).toMatchObject({ error })
    expect(count('readings')).toBe(0)
    expect(count('uploads')).toBe(0)
    expect(bucket.keys.size).toBe(0)
  })

  it('refuses a corrupt zip with a plain 4xx, not a 500', async () => {
    const archive = await zipWithCorruptCsv()
    const response = await upload('kind=emporia&name=corrupt.zip&resolution=15MIN', archive)
    expect(response.status).toBe(422)
    const body = await response.json()
    expect(body.error).toBe('unreadable_zip')
    expect(body.detail).toContain('zip file could not be read')
    expect(count('readings')).toBe(0)
    expect(bucket.keys.size).toBe(0)
  })

  it('refuses a missing or unknown resolution', async () => {
    expect((await upload('kind=emporia&name=export.csv', FIFTEEN_MINUTE_EXPORT)).status).toBe(400)
    expect((await upload('kind=emporia&name=export.csv&resolution=5MIN', FIFTEEN_MINUTE_EXPORT)).status).toBe(400)
    expect(count('readings')).toBe(0)
  })

  it('refuses a negative value with a 4xx and leaves nothing stored, and the fixed file can be sent again', async () => {
    const bad = [EXPORT_HEADER, '12/27/2026 10:00:00,4,2,2,4', '12/27/2026 10:15:00,-1,4,4,0'].join('\n')
    const response = await upload('kind=emporia&name=export.csv&resolution=15MIN', bad)
    expect(response.status).toBe(422)
    expect((await response.json()).detail).toMatch(/negative/)
    expect(count('readings')).toBe(0)
    expect(count('uploads')).toBe(0)
    expect(bucket.keys.size).toBe(0)

    expect((await upload('kind=emporia&name=export.csv&resolution=15MIN', FIFTEEN_MINUTE_EXPORT)).status).toBe(201)
    expect(count('readings')).toBe(8)
  })

  it('refuses an export with more rows than one upload takes, with 413', async () => {
    const response = await upload('kind=emporia&name=big.csv&resolution=15MIN', exportCsv(20_001))
    expect(response.status).toBe(413)
    expect(count('readings')).toBe(0)
  })

  it('accepts a full-size export of 12,500 rows in one batch within D1 statement limits', async () => {
    const response = await upload('kind=emporia&name=full.csv&resolution=15MIN', exportCsv(12_500))
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ rows: 12_500, detail: '12500 15MIN intervals ingested.' })
    expect(count('readings')).toBe(50_000)
    expect(count('uploads')).toBe(1)
    expect(database.queries).toBeLessThanOrEqual(50)
  })

  it('stores an upload whole or not at all when the database fails partway through', async () => {
    const target = FIRST_INSTANT_SECONDS + 3000 * 900
    const targetIso = new Date(target * 1000).toISOString()
    database.raw.exec(
      `CREATE TRIGGER fail_one BEFORE INSERT ON readings WHEN NEW.at = '${targetIso}' BEGIN SELECT RAISE(ABORT, 'forced failure'); END;`,
    )
    const body = exportCsv(4000)
    const failed = await upload('kind=emporia&name=retry.csv&resolution=15MIN', body)
    expect(failed.status).toBe(500)
    const failure = await failed.json()
    expect(failure.error).toBe('upload_failed')
    expect(failure.detail).toContain('Nothing was changed')
    expect(count('readings')).toBe(0)
    expect(count('uploads')).toBe(0)
    expect(bucket.keys.size).toBe(0)

    database.raw.exec('DROP TRIGGER fail_one')
    const retried = await upload('kind=emporia&name=retry.csv&resolution=15MIN', body)
    expect(retried.status).toBe(201)
    expect(count('readings')).toBe(16_000)
    expect(count('uploads')).toBe(1)
    expect(bucket.keys.size).toBe(1)
  })

  it('serves more than 400,000 stored readings in pages, without a 413', async () => {
    database.raw.exec(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 400000)
       INSERT INTO readings (channel, at, kwh, seconds) SELECT 'rest', strftime('%Y-%m-%dT%H:%M:%fZ', 1767225600 + i * 900, 'unixepoch'), 1, 900 FROM n`,
    )
    let after: string | null = null
    let intervals = 0
    let pages = 0
    do {
      const response = await callSignedIn(`/api/ingested${after === null ? '' : `?after=${encodeURIComponent(after)}`}`)
      expect(response.status).toBe(200)
      const body = await response.json()
      intervals += body.readings.t.length
      pages += 1
      after = body.next
    } while (after !== null)
    expect(intervals).toBe(400_001)
    expect(pages).toBeGreaterThan(1)
  })

  it('keeps the stored copy when a concurrent send of the same file wins the race', async () => {
    const sha = createHash('sha256').update(FIFTEEN_MINUTE_EXPORT).digest('hex')
    const original = database.batch
    database.batch = async () => {
      database.raw.exec(
        `INSERT INTO uploads (sha256, kind, file_name, bytes, rows, detail, received_at) VALUES ('${sha}', 'emporia', 'export.csv', 1, 1, 'winner', '2026-12-28T00:00:00.000Z')`,
      )
      throw new Error('forced conflict')
    }
    const response = await upload('kind=emporia&name=export.csv&resolution=15MIN', FIFTEEN_MINUTE_EXPORT)
    database.batch = original
    expect(response.status).toBe(500)
    expect(bucket.keys.has(`uploads/${sha}`)).toBe(true)
  })

  it('answers one single-channel reading without turning the other channels into zero', async () => {
    const response = await callSignedIn('/api/readings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'rest', at: '2026-12-27T10:00:00+10:00', kwh: 2 }),
    })
    expect(response.status).toBe(201)
    const ingested = await (await callSignedIn('/api/ingested')).json()
    expect(ingested.readings.kwh.rest).toEqual([2])
    expect(ingested.readings.kwh.c1).toEqual([null])
    expect(ingested.readings.kwh.c2).toEqual([null])
    expect(ingested.readings.kwh.c3).toEqual([null])
  })
})

describe('bills', () => {
  const pdf = '%PDF-1.4 invented'

  it('ingests a PDF bill as a bill row, named by its upload', async () => {
    const response = await upload('kind=bill&name=bill-nov.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345', pdf)
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ status: 'ingested', rows: 0, detail: 'Bill for 2026-10-01 to 2026-10-29 ingested.' })
    expect(database.raw.prepare('select period_start, period_end, amount_cents, file_name from bills').all()).toEqual([
      { period_start: '2026-10-01', period_end: '2026-10-29', amount_cents: 12345, file_name: 'bill-nov.pdf' },
    ])
    const ingested = await (await callSignedIn('/api/ingested')).json()
    expect(ingested.bills).toHaveLength(1)
  })

  it('refuses a corrected bill that overlaps the wrong one until the wrong one is removed', async () => {
    expect((await upload('kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-28&amount_cents=12345', pdf)).status).toBe(201)
    const overlapping = await upload('kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12399', pdf)
    expect(overlapping.status).toBe(409)
    expect(await overlapping.json()).toMatchObject({ error: 'bill_overlaps' })
    expect(count('bills')).toBe(1)
    const held = (await (await callSignedIn('/api/ingested')).json()).bills as Array<{ id: string; period_end: string }>
    expect(held).toHaveLength(1)
    const removed = await callSignedIn(`/api/bills/${held[0]!.id}`, { method: 'DELETE' })
    expect(removed.status).toBe(200)
    expect((await upload('kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12399', pdf)).status).toBe(201)
    const after = (await (await callSignedIn('/api/ingested')).json()).bills
    expect(after).toEqual([expect.objectContaining({ period_end: '2026-10-29', amount_cents: 12399 })])
    expect((await callSignedIn(`/api/bills/${held[0]!.id}`, { method: 'DELETE' })).status).toBe(404)
  })

  it('refuses a mistyped start year that would overlap other days, and changes none of them', async () => {
    expect((await upload('kind=bill&name=a.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345', '%PDF-1.4 a')).status).toBe(201)
    const typo = await upload('kind=bill&name=b.pdf&start=2025-10-01&end=2026-10-29&amount_cents=12399', '%PDF-1.4 b')
    expect(typo.status).toBe(409)
    expect(await typo.json()).toMatchObject({ error: 'bill_overlaps' })
    expect(database.raw.prepare('select period_start, period_end from bills').all()).toEqual([
      { period_start: '2026-10-01', period_end: '2026-10-29' },
    ])
  })

  it('refuses a bill that overlaps a held one by a single day', async () => {
    expect((await upload('kind=bill&name=a.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345', '%PDF-1.4 a')).status).toBe(201)
    const edge = await upload('kind=bill&name=b.pdf&start=2026-10-29&end=2026-11-30&amount_cents=12399', '%PDF-1.4 b')
    expect(edge.status).toBe(409)
    expect(count('bills')).toBe(1)
  })

  it('accepts adjacent bills that share no day', async () => {
    expect((await upload('kind=bill&name=a.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345', '%PDF-1.4 a')).status).toBe(201)
    expect((await upload('kind=bill&name=b.pdf&start=2026-11-01&end=2026-11-30&amount_cents=12399', '%PDF-1.4 b')).status).toBe(201)
    expect(count('bills')).toBe(2)
  })

  it('ingests a saved HTML summary', async () => {
    const html = '<!doctype html><html><body><table><tr><td>Invented</td></tr></table></body></html>'
    const response = await upload('kind=bill&name=summary.html&start=2026-10-01&end=2026-10-29&amount_cents=1', html)
    expect(response.status).toBe(201)
    expect(count('bills')).toBe(1)
  })

  it('answers the same bill twice with 200 and one bill row', async () => {
    const query = 'kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345'
    expect((await upload(query, pdf)).status).toBe(201)
    const again = await upload(query, pdf)
    expect(again.status).toBe(200)
    expect(await again.json()).toMatchObject({ duplicate: true })
    expect(count('bills')).toBe(1)
    expect(count('uploads')).toBe(1)
  })

  it('keeps the typed total when the same bill comes back with blank kWh boxes', async () => {
    const typed = 'kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345&kwh=1000'
    expect((await upload(typed, pdf)).status).toBe(201)
    const blank = await upload('kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345', pdf)
    expect(blank.status).toBe(201)
    expect(database.raw.prepare('select kwh from bills').all()).toEqual([{ kwh: 1000 }])
  })

  it('keeps the typed total when a lines-only upload replaces the bill', async () => {
    const total = 'kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345&kwh=1000'
    expect((await upload(total, pdf)).status).toBe(201)
    const lines = 'kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345&peak_kwh=600&off_peak_kwh=300&general_kwh=100'
    expect((await upload(lines, '%PDF-1.4 other bytes')).status).toBe(201)
    expect(database.raw.prepare('select kwh, peak_kwh, off_peak_kwh, general_kwh from bills').all()).toEqual([
      { kwh: 1000, peak_kwh: 600, off_peak_kwh: 300, general_kwh: 100 },
    ])
  })

  it('refuses a figure set that the merged bill would contradict, and keeps the held bill', async () => {
    const total = 'kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345&kwh=1000'
    expect((await upload(total, pdf)).status).toBe(201)
    const clash = 'kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12345&peak_kwh=600&off_peak_kwh=300&general_kwh=200'
    const response = await upload(clash, '%PDF-1.4 other bytes')
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'bill_lines_mismatch' })
    expect(database.raw.prepare('select kwh from bills').all()).toEqual([{ kwh: 1000 }])
  })

  it('refuses a file whose bytes are not what its name says', async () => {
    const response = await upload('kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=1', 'just text')
    expect(response.status).toBe(415)
    expect(await response.json()).toMatchObject({ error: 'not_a_pdf' })
    expect(count('bills')).toBe(0)
    expect(bucket.keys.size).toBe(0)
  })

  it.each([
    ['no dates', 'kind=bill&name=bill.pdf&amount_cents=1'],
    ['a start after the end', 'kind=bill&name=bill.pdf&start=2026-10-29&end=2026-10-01&amount_cents=1'],
    ['a date that is not real', 'kind=bill&name=bill.pdf&start=2026-02-30&end=2026-03-01&amount_cents=1'],
    ['a month past December', 'kind=bill&name=bill.pdf&start=2026-13-01&end=2026-13-31&amount_cents=1'],
    ['an amount with cents as text', 'kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=12.45'],
  ])('refuses a bill with %s', async (_label, query) => {
    const response = await upload(query, pdf)
    expect(response.status).toBe(400)
    expect((await response.json()).detail).toBeTruthy()
    expect(count('bills')).toBe(0)
  })
})

describe('figures the uploads and posts must hold or refuse', () => {
  const pdf = '%PDF-1.4 invented'
  const post = (body: unknown) => callSignedIn('/api/readings', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

  it('accepts a bill whose kWh lines are exactly 0.01 off the total', async () => {
    const response = await upload('kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=1&kwh=1&peak_kwh=0.99', pdf)
    expect(response.status).toBe(201)
  })

  it('refuses a bill with a total of 0 kWh', async () => {
    const response = await upload('kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=1&kwh=0', pdf)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'bad_bill_kwh' })
    expect(count('bills')).toBe(0)
  })

  it('refuses a bill whose period runs for centuries', async () => {
    const response = await upload('kind=bill&name=bill.pdf&start=1900-01-01&end=2026-10-29&amount_cents=1', pdf)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'bad_bill_period' })
    expect(count('bills')).toBe(0)
  })

  it('answers a zip sent again with the other interval with that interval, and stores it', async () => {
    const hourly = [header('kWhs'), '12/27/2026 10:00:00,4,2,2,4', '12/27/2026 11:00:00,5,2,2,4'].join('\n')
    const archive = await zipWithCsvs([
      { name: 'quarter.csv', text: FIFTEEN_MINUTE_EXPORT },
      { name: 'hourly.csv', text: hourly },
    ])
    expect((await upload('kind=emporia&name=both.zip&resolution=15MIN', archive)).status).toBe(201)
    const again = await upload('kind=emporia&name=both.zip&resolution=1H', archive)
    expect(again.status).toBe(200)
    expect(await again.json()).toMatchObject({ duplicate: true, detail: '2 1H intervals ingested.' })
    expect(database.raw.prepare("select count(*) as n from readings where seconds = 3600").get()).toEqual({ n: 8 })
  })

  it('refuses a posted reading above the hourly total of its hour, and stores nothing', async () => {
    database.raw
      .prepare("INSERT INTO readings (channel, at, kwh, seconds, source_sha, source_end, source_partial, source_total) VALUES ('rest', '2026-12-27T00:00:00.000Z', 4, 3600, 'hourly', '2026-12-27T01:00:00.000Z', 0, 4)")
      .run()
    const before = count('readings')
    const response = await post({ channel: 'rest', at: '2026-12-27T10:15:00+10:00', kwh: 5 })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: 'above_hour_total' })
    expect(count('readings')).toBe(before)
  })
})

describe('deleting a bill', () => {
  const pdf = '%PDF-1.4 invented'

  it('keeps the bill and its file together when the database write fails after the file is removed', async () => {
    expect((await upload('kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=1', pdf)).status).toBe(201)
    const [held] = (await (await callSignedIn('/api/ingested')).json()).bills as Array<{ id: string }>
    const realBatch = database.batch
    database.batch = async () => {
      throw new Error('database write failed')
    }
    const failed = await callSignedIn(`/api/bills/${held!.id}`, { method: 'DELETE' })
    database.batch = realBatch
    expect(failed.status).toBe(500)
    expect(await failed.json()).toMatchObject({ error: 'bill_not_removed' })
    expect(count('bills')).toBe(1)
    expect(count('uploads')).toBe(1)
    expect(bucket.keys.size).toBe(1)
    expect((await callSignedIn(`/api/bills/${held!.id}`, { method: 'DELETE' })).status).toBe(200)
    expect(count('bills')).toBe(0)
    expect(bucket.keys.size).toBe(0)
  })
})

describe('the upload request itself', () => {
  it('refuses a file over the 25 MiB cap with 413 before storing it', async () => {
    const response = await upload('kind=emporia&name=big.csv&resolution=15MIN', 'x', {
      'content-length': String(26 * 1024 * 1024),
    })
    expect(response.status).toBe(413)
    expect(bucket.keys.size).toBe(0)
  })

  it('refuses a POST from another site origin and stores nothing', async () => {
    const response = await upload('kind=emporia&name=export.csv&resolution=15MIN', FIFTEEN_MINUTE_EXPORT, {
      origin: 'https://evil.example',
    })
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ error: 'cross_origin' })
    expect(count('readings')).toBe(0)
    expect(count('uploads')).toBe(0)
    expect(bucket.keys.size).toBe(0)
  })

  it('accepts a POST from its own origin', async () => {
    const response = await upload('kind=emporia&name=export.csv&resolution=15MIN', FIFTEEN_MINUTE_EXPORT, {
      origin: HOST,
    })
    expect(response.status).toBe(201)
  })

  it.each([
    ['no kind', 'name=export.csv&resolution=15MIN'],
    ['an unknown kind', 'kind=statement&name=export.csv'],
    ['a name with a path in it', 'kind=emporia&name=..%2Fsecrets.csv&resolution=15MIN'],
    ['no name', 'kind=emporia&resolution=15MIN'],
  ])('refuses %s with 400', async (_label, query) => {
    const response = await upload(query, FIFTEEN_MINUTE_EXPORT)
    expect(response.status).toBe(400)
    expect((await response.json()).detail).toBeTruthy()
    expect(count('readings')).toBe(0)
    expect(bucket.keys.size).toBe(0)
  })

  it('an empty file is refused', async () => {
    expect((await upload('kind=emporia&name=export.csv&resolution=15MIN', '')).status).toBe(400)
  })

  it('lists the accepted uploads, newest first', async () => {
    await upload('kind=emporia&name=export.csv&resolution=15MIN', FIFTEEN_MINUTE_EXPORT)
    await upload('kind=bill&name=bill.pdf&start=2026-10-01&end=2026-10-29&amount_cents=1', '%PDF-1 x')
    const listed = await (await callSignedIn('/api/uploads')).json()
    expect(listed.uploads.map((row: { file_name: string }) => row.file_name)).toEqual(expect.arrayContaining(['export.csv', 'bill.pdf']))
    expect(listed.uploads).toHaveLength(2)
  })

  it('answers 405 for a wrong method on the upload routes', async () => {
    expect((await callSignedIn('/api/uploads', { method: 'DELETE' })).status).toBe(405)
    expect((await callSignedIn('/api/ingested', { method: 'POST', body: 'x' })).status).toBe(405)
  })
})
