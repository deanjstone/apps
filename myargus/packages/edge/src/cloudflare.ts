// The client the snapshot reader uses. It can list and run a GraphQL query and nothing else: there is
// no method that changes a resource, so a reader built on it cannot either. The plan job holds only
// the `edge-plan` token, and this is the second lock behind it.

const API = 'https://api.cloudflare.com/client/v4'
const MAX_PAGES = 50

export interface ReadOnlyClient {
  // Every row of a list endpoint, following result_info pages in order.
  list: (path: string, query?: Record<string, string>) => Promise<unknown[]>
  // The `data` of a GraphQL Analytics query. A mutation is refused before any request.
  graphql: (query: string, variables: Record<string, unknown>) => Promise<unknown>
}

export interface ClientOptions {
  token: string
  fetch?: typeof fetch
  baseUrl?: string
}

interface Envelope {
  success?: boolean
  errors?: { code?: number; message?: string }[] | null
  result?: unknown
  result_info?: { total_pages?: number }
  data?: unknown
}

const isEnvelope = (value: unknown): value is Envelope => typeof value === 'object' && value !== null

const describeErrors = (envelope: Envelope): string =>
  (envelope.errors ?? []).map((error) => `${error.message ?? 'unknown error'}${error.code === undefined ? '' : ` (code ${error.code})`}`).join('; ')

export const createReadOnlyClient = (options: ClientOptions): ReadOnlyClient => {
  const send = options.fetch ?? fetch
  const base = options.baseUrl ?? API

  // No message leaves this module with the token in it, whatever Cloudflare echoes back.
  const scrub = (text: string): string => (options.token === '' ? text : text.replaceAll(options.token, '[token]'))

  const request = async (label: string, url: string, init: RequestInit): Promise<Envelope> => {
    const failure = (reason: string): Error => new Error(scrub(`Cloudflare ${label} failed: ${reason}`))
    let response: Response
    try {
      response = await send(url, { ...init, headers: { Authorization: `Bearer ${options.token}`, 'Content-Type': 'application/json' } })
    } catch (error) {
      throw failure(error instanceof Error ? error.message : 'the request did not complete')
    }
    const raw: unknown = await response.json().catch(() => undefined)
    const envelope: Envelope = isEnvelope(raw) ? raw : {}
    const detail = describeErrors(envelope)
    if (!response.ok) throw failure(`HTTP ${response.status}${detail === '' ? '' : ` ${detail}`}`)
    if (envelope.success === false) throw failure(detail === '' ? 'success was false' : detail)
    return envelope
  }

  const list = async (path: string, query: Record<string, string> = {}): Promise<unknown[]> => {
    const rows: unknown[] = []
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const params = new URLSearchParams(query)
      if (page > 1) params.set('page', String(page))
      const suffix = params.size === 0 ? '' : `?${params.toString()}`
      const envelope = await request(`GET ${path}`, `${base}${path}${suffix}`, { method: 'GET' })
      if (Array.isArray(envelope.result)) rows.push(...envelope.result)
      const totalPages = envelope.result_info?.total_pages ?? 1
      if (page >= totalPages) return rows
    }
    throw new Error(`Cloudflare GET ${path} failed: more than ${MAX_PAGES} pages`)
  }

  const graphql = async (query: string, variables: Record<string, unknown>): Promise<unknown> => {
    if (/\b(mutation|subscription)\b/i.test(query)) throw new Error('this client only reads: a GraphQL mutation or subscription is refused')
    const envelope = await request('POST /graphql', `${base}/graphql`, { method: 'POST', body: JSON.stringify({ query, variables }) })
    const detail = describeErrors(envelope)
    if (detail !== '') throw new Error(scrub(`Cloudflare POST /graphql failed: ${detail}`))
    return envelope.data
  }

  return { list, graphql }
}
