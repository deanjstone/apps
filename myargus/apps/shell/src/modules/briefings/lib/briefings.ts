// Client for the briefings API in example-owner/private-repo apps/privaterepo (src/briefings/, issue,
// issue), reached through the hub's browser routes under /api behind
// Cloudflare Access. The base URL comes from the build-time VITE_BRIEFINGS_API_URL (for
// example the ops hub root plus api). The Access cookie rides along with
// `credentials: 'include'`; when it has lapsed Access answers with a redirect to its login,
// which `redirect: 'manual'` turns into an opaque redirect instead of a CORS failure.

export type ReviewState = 'pending' | 'keep' | 'edit' | 'delete'
export type CorrectionAction = 'keep' | 'edit' | 'delete'

export interface OpsItem {
  /** The ops group: `issues-filed`, `issues-mirrored`, `lint`, `prs`, `sessions`, … */
  section: string
  title: string
  url: string | null
  detail: string | null
}

export interface MemoryReview {
  memory_id: string
  title: string
  /** The memory's path in the vault. */
  file: string
  state: ReviewState
}

export interface DigestAction {
  label: string
  url: string | null
}

export interface DigestItem {
  title: string
  detail: string | null
  url: string | null
  /** A label that gathers related items (for example "BWS migration"); null groups by the repo in the title. */
  group: string | null
  done: boolean
  /** The one recommended action for this item. */
  action: DigestAction | null
}

/** One part of the morning digest. `kind` is needs-you, promotion-cards, held-flags, slots, overnight-review or errors; an unknown one still renders. */
export interface DigestSection {
  kind: string
  items: DigestItem[]
}

/** The tick's morning digest folded into the day's briefing; absent on a day with none. */
export interface Digest {
  /** UTC ISO time the digest was built. */
  built_at: string
  sections: DigestSection[]
}

export interface Briefing {
  date: string
  ops: OpsItem[]
  news: string
  memories: MemoryReview[]
  digest?: Digest | null
  created_at: string
  updated_at: string
}

export interface BriefingSummary {
  date: string
  ops: number
  memories: number
  pending_reviews: number
  created_at: string
  updated_at: string
}

export interface Correction {
  id: string
  briefing_date: string
  memory_id: string
  title: string
  file: string
  action: CorrectionAction
  text: string | null
  device: string
  created_at: string
  applied_at: string | null
}

export interface CorrectionRequest {
  memory_id: string
  action: CorrectionAction
  text?: string
}

export type BriefingsErrorKind = 'unreachable' | 'unauthorised' | 'not-found' | 'rejected' | 'server' | 'invalid'
export interface BriefingsError {
  kind: BriefingsErrorKind
  message: string
}
export type BriefingsResult<T> = { ok: true; data: T } | { ok: false; error: BriefingsError }

type FetchImpl = typeof fetch

export function readBriefingsApiUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim()
  if (!trimmed) {
    return null
  }
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null
  }
  return trimmed.replace(/\/+$/, '')
}

export const BRIEFINGS_API_URL = readBriefingsApiUrl(import.meta.env.VITE_BRIEFINGS_API_URL as string | undefined)

function failure(kind: BriefingsErrorKind, message: string): { ok: false; error: BriefingsError } {
  return { ok: false, error: { kind, message } }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

function originOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin
  } catch {
    return baseUrl
  }
}

async function send<T>(
  baseUrl: string,
  path: string,
  init: RequestInit,
  fetchImpl: FetchImpl,
  parse: (body: unknown) => T | null
): Promise<BriefingsResult<T>> {
  let response: Response
  try {
    response = await fetchImpl(`${baseUrl}${path}`, { ...init, credentials: 'include', redirect: 'manual' })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return failure(
      'unreachable',
      `Couldn't reach ${originOf(baseUrl)} (${reason}). Check your Access session is current, the hub is up, and it allows CORS with credentials from this origin.`
    )
  }

  if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
    return failure('unauthorised', `Cloudflare Access did not accept this session. Sign in at ${originOf(baseUrl)} and reload.`)
  }

  const body = await readBody(response)
  const hubError = isRecord(body) && typeof body['error'] === 'string' ? body['error'] : null

  if (response.status === 404) {
    return failure('not-found', hubError ?? 'not found')
  }
  if (response.status >= 400 && response.status < 500) {
    return failure('rejected', hubError ?? `The hub rejected the request (HTTP ${response.status}).`)
  }
  if (!response.ok) {
    return failure('server', hubError ?? `The hub returned HTTP ${response.status} with an unexpected response body.`)
  }

  const data = parse(body)
  return data === null ? failure('invalid', 'The hub returned a response this page does not understand.') : { ok: true, data }
}

function isBriefing(body: unknown): body is Briefing {
  return (
    isRecord(body) &&
    typeof body['date'] === 'string' &&
    typeof body['news'] === 'string' &&
    Array.isArray(body['ops']) &&
    Array.isArray(body['memories'])
  )
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null)

function readDigestItem(value: unknown): DigestItem | null {
  if (!isRecord(value)) return null
  const title = text(value['title'])
  if (title === null) return null
  const action = isRecord(value['action']) && text(value['action']['label']) !== null
    ? { label: text(value['action']['label']) as string, url: text(value['action']['url']) }
    : null
  return { title, detail: text(value['detail']), url: text(value['url']), group: text(value['group']), done: value['done'] === true, action }
}

/** A digest this page can show, or null. Items and sections it cannot read are dropped, never fatal. */
export function readDigest(value: unknown): Digest | null {
  if (!isRecord(value) || !Array.isArray(value['sections'])) return null
  const builtAt = text(value['built_at'])
  if (builtAt === null) return null
  const sections = value['sections'].flatMap((section): DigestSection[] => {
    if (!isRecord(section) || typeof section['kind'] !== 'string' || !Array.isArray(section['items'])) return []
    const items = section['items'].map(readDigestItem).filter((item): item is DigestItem => item !== null)
    return [{ kind: section['kind'], items }]
  })
  return { built_at: builtAt, sections }
}

function readBriefing(body: Briefing): Briefing {
  const { digest: rawDigest, ...rest } = body as Briefing & { digest?: unknown }
  const digest = readDigest(rawDigest)
  return digest ? { ...rest, digest } : rest
}

function isCorrection(body: unknown): body is Correction {
  return isRecord(body) && typeof body['id'] === 'string' && typeof body['memory_id'] === 'string'
}

export function listBriefings(baseUrl: string, fetchImpl: FetchImpl = fetch): Promise<BriefingsResult<BriefingSummary[]>> {
  return send(baseUrl, '/briefings', { headers: { Accept: 'application/json' } }, fetchImpl, (body) =>
    isRecord(body) && Array.isArray(body['briefings']) ? (body['briefings'] as BriefingSummary[]) : null
  )
}

export function getLatestBriefing(baseUrl: string, fetchImpl: FetchImpl = fetch): Promise<BriefingsResult<Briefing>> {
  return send(baseUrl, '/briefings/latest', { headers: { Accept: 'application/json' } }, fetchImpl, (body) => (isBriefing(body) ? readBriefing(body) : null))
}

export function getBriefing(baseUrl: string, date: string, fetchImpl: FetchImpl = fetch): Promise<BriefingsResult<Briefing>> {
  return send(baseUrl, `/briefings/${date}`, { headers: { Accept: 'application/json' } }, fetchImpl, (body) => (isBriefing(body) ? readBriefing(body) : null))
}

export function correctMemory(
  baseUrl: string,
  date: string,
  request: CorrectionRequest,
  fetchImpl: FetchImpl = fetch
): Promise<BriefingsResult<Correction>> {
  return send(
    baseUrl,
    `/briefings/${date}/corrections`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) },
    fetchImpl,
    (body) => (isCorrection(body) ? body : null)
  )
}
