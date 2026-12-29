import { readFileSync } from 'node:fs'
import { parse } from 'smol-toml'
import { describe, expect, it } from 'vitest'
import worker, { type Env } from './index'

const JWT = 'header.payload.signature'

// Only `fetch` is used; a Fetcher's `connect` is never called by the Worker.
const fetcherOf = (fetch: (request: Request) => Promise<Response>) => ({ fetch }) as Fetcher

const makeEnv = (overrides: Partial<Env> = {}) => {
  const hubSeen: Request[] = []
  const assetsSeen: Request[] = []
  const env: Env = {
    HUB: fetcherOf(async (request) => {
      hubSeen.push(request)
      return new Response('from hub')
    }),
    ASSETS: fetcherOf(async (request) => {
      assetsSeen.push(request)
      const { pathname } = new URL(request.url)
      if (pathname.startsWith('/assets/')) {
        return new Response('body{}', { headers: { 'content-type': 'text/css', 'cache-control': 'public, max-age=31536000, immutable' } })
      }
      if (pathname === '/sw.js') return new Response('self.skipWaiting()', { headers: { 'content-type': 'text/javascript' } })
      return new Response('<html>spa</html>', { headers: { 'content-type': 'text/html' } })
    }),
    EDGE_SECRET: 'worker-secret',
    ...overrides,
  }
  return { env, hubSeen, assetsSeen }
}

const get = (path: string, headers: Record<string, string> = {}) => new Request(`https://ops.example.invalid${path}`, { headers })

describe('ops-ui worker', () => {
  it('forwards /api/* to the hub binding with the secret and the Access JWT', async () => {
    const { env, hubSeen, assetsSeen } = makeEnv()
    const response = await worker.fetch(get('/api/events', { 'cf-access-jwt-assertion': JWT }), env)
    expect(await response.text()).toBe('from hub')
    expect(assetsSeen).toHaveLength(0)
    expect(hubSeen[0]!.headers.get('x-edge-secret')).toBe('worker-secret')
    expect(hubSeen[0]!.headers.get('cf-access-jwt-assertion')).toBe(JWT)
    expect(new URL(hubSeen[0]!.url).pathname).toBe('/api/events')
  })

  it('serves everything else from the assets binding and never calls the hub', async () => {
    const { env, hubSeen, assetsSeen } = makeEnv()
    const response = await worker.fetch(get('/hub/briefings'), env)
    expect(await response.text()).toBe('<html>spa</html>')
    expect(hubSeen).toHaveLength(0)
    expect(assetsSeen).toHaveLength(1)
  })

  it('serves index.html and sw.js no-store', async () => {
    const { env } = makeEnv()
    expect((await worker.fetch(get('/'), env)).headers.get('cache-control')).toBe('no-store')
    expect((await worker.fetch(get('/sw.js'), env)).headers.get('cache-control')).toBe('no-store')
  })

  it('leaves hashed assets cacheable', async () => {
    const { env } = makeEnv()
    const response = await worker.fetch(get('/assets/index-abc123.css'), env)
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  })

  it('answers 500 for /api/* when the shared secret is not set, and does not call the hub', async () => {
    const { env, hubSeen } = makeEnv({ EDGE_SECRET: '' })
    const response = await worker.fetch(get('/api/events', { 'cf-access-jwt-assertion': JWT }), env)
    expect(response.status).toBe(500)
    expect(hubSeen).toHaveLength(0)
  })

  it('still serves the UI when the shared secret is not set', async () => {
    const { env } = makeEnv({ EDGE_SECRET: '' })
    expect((await worker.fetch(get('/'), env)).status).toBe(200)
  })
})

describe('ops-ui wrangler.toml', () => {
  const config = parse(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')) as Record<string, any>

  it('binds the hub over a Workers VPC service, remote', () => {
    expect(config.vpc_services).toHaveLength(1)
    expect(config.vpc_services[0]).toMatchObject({ binding: 'HUB', remote: true })
  })

  it('serves static assets with SPA fallback, worker first', () => {
    expect(config.assets).toMatchObject({ binding: 'ASSETS', not_found_handling: 'single-page-application', run_worker_first: true })
  })

  it('claims no route and no custom domain: the registry owns hostnames (ADR-012, decision 6)', () => {
    expect(config.route).toBeUndefined()
    expect(config.routes).toBeUndefined()
    expect(config.workers_dev).toBe(false)
  })
})
