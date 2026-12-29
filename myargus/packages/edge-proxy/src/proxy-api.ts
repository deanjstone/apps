const ACCESS_JWT_HEADER = 'cf-access-jwt-assertion'
const EDGE_SECRET_HEADER = 'x-edge-secret'

export interface ProxyApiOptions {
  // The Workers VPC service binding (`[[vpc_services]]`, called as `env.X.fetch()`).
  binding: Fetcher
  // The per-app shared secret the origin checks in `X-Edge-Secret`. A Worker secret, never in the repo.
  secret: string
  // The path the Worker forwards, e.g. `/api`: that path and everything below it. Anything else is a 404.
  prefix: string
}

const normalisePrefix = (prefix: string): string => {
  const trimmed = prefix.length > 1 ? prefix.replace(/\/+$/, '') : prefix
  if (!trimmed.startsWith('/') || trimmed === '/') {
    throw new Error(`proxyApi: prefix must be a path below the root, such as "/api" (got "${prefix}")`)
  }
  return trimmed
}

const underPrefix = (pathname: string, prefix: string): boolean => pathname === prefix || pathname.startsWith(`${prefix}/`)

// Returns the forwarding function for one app's Worker. It builds nothing from the request except
// the forwarded copy: method, path, query, headers and body go to the origin as they came, with two
// differences. The Access JWT is passed through unchanged (the origin still verifies it, so it never
// trusts the Worker alone), and `X-Edge-Secret` is set to this app's secret, overwriting anything the
// browser sent, so the origin can tell which Worker called. The origin's response comes back as the
// same object, so a streaming body (SSE) and a WebSocket upgrade are not buffered or rewrapped.
//
// A request without the Access JWT did not come through Access (a workers.dev address, a mis-set
// route): it is refused here rather than forwarded for the origin to refuse.
//
// The SSE heartbeat is the origin's job, not this function's: a stream silent for 900 s or more is
// lost through Workers VPC (spike issue), and privaterepo sends a comment line every 25 s.
export const proxyApi = ({ binding, secret, prefix }: ProxyApiOptions): ((request: Request) => Promise<Response>) => {
  if (secret.trim() === '') throw new Error('proxyApi: secret must not be empty')
  const base = normalisePrefix(prefix)

  return async (request) => {
    if (!underPrefix(new URL(request.url).pathname, base)) return new Response('Not found', { status: 404 })
    if (!request.headers.get(ACCESS_JWT_HEADER)) return new Response('Unauthorized', { status: 401 })

    const headers = new Headers(request.headers)
    headers.set(EDGE_SECRET_HEADER, secret)

    try {
      return await binding.fetch(new Request(request, { headers }))
    } catch {
      return new Response('Bad gateway', { status: 502 })
    }
  }
}
