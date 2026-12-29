import { describe, expect, it } from 'vitest'
import { proxyApi } from '../src'

// Only `fetch` is used; a Fetcher's `connect` is never called by the proxy.
const fetcherOf = (fetch: (request: Request) => Promise<Response>) => ({ fetch }) as Fetcher

// A binding that records what it was asked and answers with `respond`. It stands in for the Workers
// VPC service binding (`env.X.fetch()`); nothing here touches the network.
const fakeBinding = (respond: (request: Request) => Response | Promise<Response>) => {
  const seen: Request[] = []
  return {
    seen,
    binding: fetcherOf(async (request: Request) => {
      seen.push(request)
      return respond(request)
    }),
  }
}

const JWT = 'header.payload.signature'
const apiRequest = (path: string, init: RequestInit = {}) =>
  new Request(`https://ops.example.invalid${path}`, {
    ...init,
    headers: { 'cf-access-jwt-assertion': JWT, ...(init.headers as Record<string, string>) },
  })

describe('proxyApi', () => {
  it('forwards a path under the prefix to the binding unchanged, with the secret added', async () => {
    const { binding, seen } = fakeBinding(() => new Response('ok'))
    const proxy = proxyApi({ binding, secret: 's3cret', prefix: '/api' })

    const response = await proxy(apiRequest('/api/briefings?day=2026-11-26'))

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('ok')
    expect(seen).toHaveLength(1)
    const forwarded = seen[0]!
    expect(new URL(forwarded.url).pathname + new URL(forwarded.url).search).toBe('/api/briefings?day=2026-11-26')
    expect(forwarded.headers.get('x-edge-secret')).toBe('s3cret')
  })

  it('passes the Access JWT through byte for byte', async () => {
    const { binding, seen } = fakeBinding(() => new Response('ok'))
    await proxyApi({ binding, secret: 's', prefix: '/api' })(apiRequest('/api/x'))
    expect(seen[0]!.headers.get('cf-access-jwt-assertion')).toBe(JWT)
  })

  it('replaces an X-Edge-Secret the browser sent', async () => {
    const { binding, seen } = fakeBinding(() => new Response('ok'))
    await proxyApi({ binding, secret: 'real', prefix: '/api' })(apiRequest('/api/x', { headers: { 'x-edge-secret': 'forged' } }))
    expect(seen[0]!.headers.get('x-edge-secret')).toBe('real')
  })

  it('forwards method, headers and body', async () => {
    const { binding, seen } = fakeBinding(() => new Response(null, { status: 204 }))
    const response = await proxyApi({ binding, secret: 's', prefix: '/api' })(
      apiRequest('/api/memory/review', { method: 'POST', body: '{"keep":true}', headers: { 'content-type': 'application/json', 'x-trace': 'abc' } }),
    )
    expect(response.status).toBe(204)
    const forwarded = seen[0]!
    expect(forwarded.method).toBe('POST')
    expect(forwarded.headers.get('content-type')).toBe('application/json')
    expect(forwarded.headers.get('x-trace')).toBe('abc')
    expect(await forwarded.text()).toBe('{"keep":true}')
  })

  it('matches the prefix itself and anything below it, not a lookalike', async () => {
    const { binding, seen } = fakeBinding(() => new Response('ok'))
    const proxy = proxyApi({ binding, secret: 's', prefix: '/api' })

    expect((await proxy(apiRequest('/api'))).status).toBe(200)
    expect((await proxy(apiRequest('/api/'))).status).toBe(200)
    expect((await proxy(apiRequest('/apiary'))).status).toBe(404)
    expect((await proxy(apiRequest('/other/api/x'))).status).toBe(404)
    expect(seen).toHaveLength(2)
  })

  it('accepts a prefix written with a trailing slash', async () => {
    const { binding, seen } = fakeBinding(() => new Response('ok'))
    const proxy = proxyApi({ binding, secret: 's', prefix: '/api/' })
    expect((await proxy(apiRequest('/api/x'))).status).toBe(200)
    expect((await proxy(apiRequest('/apix'))).status).toBe(404)
    expect(seen).toHaveLength(1)
  })

  it('refuses a request with no Access JWT without calling the origin', async () => {
    const { binding, seen } = fakeBinding(() => new Response('ok'))
    const proxy = proxyApi({ binding, secret: 's', prefix: '/api' })
    const response = await proxy(new Request('https://ops.example.invalid/api/x'))
    expect(response.status).toBe(401)
    expect(seen).toHaveLength(0)
  })

  it('answers 502 with a plain body when the binding throws, leaking nothing', async () => {
    const binding = fetcherOf(async () => {
      throw new Error('tunnel origin-detail-marker refused')
    })
    const response = await proxyApi({ binding, secret: 'topsecret', prefix: '/api' })(apiRequest('/api/x'))
    expect(response.status).toBe(502)
    const text = await response.text()
    expect(text).not.toContain('origin-detail-marker')
    expect(text).not.toContain('topsecret')
  })

  it('returns the origin response untouched: status, headers and the same streaming body', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(': ping\n\n'))
      },
    })
    const origin = new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } })
    const { binding } = fakeBinding(() => origin)

    const response = await proxyApi({ binding, secret: 's', prefix: '/api' })(apiRequest('/api/events'))

    expect(response).toBe(origin)
  })

  it.each([
    ['empty secret', { secret: '', prefix: '/api' }],
    ['blank secret', { secret: '   ', prefix: '/api' }],
    ['empty prefix', { secret: 's', prefix: '' }],
    ['prefix without a leading slash', { secret: 's', prefix: 'api' }],
    ['root prefix', { secret: 's', prefix: '/' }],
  ])('refuses to build with %s', (_name, options) => {
    const { binding } = fakeBinding(() => new Response('ok'))
    expect(() => proxyApi({ binding, ...options })).toThrow()
  })
})
