import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// A stand-in for fetch that answers from recorded Cloudflare responses. No test touches the network.

export const ZONE_ID = 'zone0000000000000000000000000001'
export const ACCOUNT_ID = 'acct0000000000000000000000000001'
export const TOKEN = 'edge-plan-secret-value'

export const recorded = (name: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/cloudflare/${name}.json`, import.meta.url)), 'utf8'))

export interface RecordedCall {
  method: string
  pathname: string
  search: URLSearchParams
  authorization: string | null
  body: string | null
}

export type Router = (call: RecordedCall) => unknown

const isStatusReply = (reply: unknown): reply is { status: number; body: unknown } =>
  typeof reply === 'object' && reply !== null && 'status' in reply && 'body' in reply

export const fakeFetch = (router: Router): { fetch: typeof fetch; calls: RecordedCall[] } => {
  const calls: RecordedCall[] = []
  const fetchStub = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    const headers = new Headers(init?.headers)
    const call: RecordedCall = {
      method: init?.method ?? 'GET',
      pathname: url.pathname,
      search: url.searchParams,
      authorization: headers.get('authorization'),
      body: typeof init?.body === 'string' ? init.body : null,
    }
    calls.push(call)
    const reply = router(call)
    if (reply === undefined) return Promise.resolve(new Response(JSON.stringify({ success: false, errors: [{ code: 7003, message: 'no such route' }] }), { status: 404 }))
    const status = isStatusReply(reply) ? reply.status : 200
    const body = isStatusReply(reply) ? reply.body : reply
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
  }
  return { fetch: fetchStub as typeof fetch, calls }
}

// The whole recorded world: every endpoint the reader calls, answered from the fixtures.
export const recordedWorld = (overrides: Router = () => undefined): Router => (call) => {
  const override = overrides(call)
  if (override !== undefined) return override
  const { method, pathname, search } = call
  if (method === 'GET' && pathname === '/client/v4/zones') return recorded('zones')
  if (method === 'GET' && pathname === `/client/v4/zones/${ZONE_ID}/dns_records`) return recorded(search.get('page') === '2' ? 'dns-page-2' : 'dns-page-1')
  if (method === 'GET' && pathname === `/client/v4/zones/${ZONE_ID}/workers/routes`) return recorded('worker-routes')
  if (method === 'GET' && pathname === `/client/v4/accounts/${ACCOUNT_ID}/workers/domains`) return recorded('worker-domains')
  if (method === 'GET' && pathname === `/client/v4/accounts/${ACCOUNT_ID}/workers/scripts`) return recorded('worker-scripts')
  if (method === 'GET' && pathname === `/client/v4/accounts/${ACCOUNT_ID}/pages/projects`) return recorded('pages-projects')
  if (method === 'GET' && pathname === `/client/v4/accounts/${ACCOUNT_ID}/access/apps`) return recorded('access-apps')
  if (method === 'POST' && pathname === '/client/v4/graphql') return recorded('graphql-hits')
  return undefined
}
