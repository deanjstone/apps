import { afterEach, describe, expect, it, vi } from 'vitest'
import { sign } from 'hono/jwt'
import app from './index'

const env = {
  SUPABASE_JWT_SECRET: 'test-secret',
  SUPABASE_URL: 'https://project.supabase.test',
  ENVIRONMENT: 'test',
  JOBS_ORIGIN_HOST: 'origin.jobs.test',
  CF_ACCESS_CLIENT_ID: 'access-id.access',
  CF_ACCESS_CLIENT_SECRET: 'access-secret',
  ALLOWED_USER_IDS: 'user-1',
}
const jwksUrl = `${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`
const allowedOrigin = 'https://example.invalid'

const nowSeconds = () => Math.floor(Date.now() / 1000)
const validToken = () => sign({ sub: 'user-1', role: 'authenticated', exp: nowSeconds() + 3600 }, env.SUPABASE_JWT_SECRET)

const base64Url = (value: object) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const generateEs256Key = () =>
  crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as Promise<CryptoKeyPair>

const signEs256 = async (privateKey: CryptoKey, claims: object, kid = 'key-1') => {
  const signingInput = `${base64Url({ alg: 'ES256', typ: 'JWT', kid })}.${base64Url(claims)}`
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(signingInput))
  const encoded = btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${signingInput}.${encoded}`
}

const jwksResponse = async (publicKey: CryptoKey, kid = 'key-1') => {
  const jwk = await crypto.subtle.exportKey('jwk', publicKey)
  return new Response(JSON.stringify({ keys: [{ ...jwk, kid, alg: 'ES256', use: 'sig' }] }))
}

const rolesBody = JSON.stringify({ asOf: '2026-10-22', roles: [{ id: 'a05000000000000002', fitScore: null }] })

const stubOrigin = (response: Response | (() => Response) = () => new Response(rolesBody, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })) => {
  const fetchSpy = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    typeof response === 'function' ? response() : response,
  )
  vi.stubGlobal('fetch', fetchSpy)
  return fetchSpy
}

const get = async (path: string, init: { authorization?: string | null; origin?: string; method?: string } = {}, testEnv: object = env) => {
  const headers = new Headers()
  const authorization = init.authorization === undefined ? `Bearer ${await validToken()}` : init.authorization
  if (authorization !== null) headers.set('Authorization', authorization)
  if (init.origin) headers.set('Origin', init.origin)
  return app.request(path, { method: init.method ?? 'GET', headers }, testEnv)
}

const originCall = (fetchSpy: ReturnType<typeof stubOrigin>) => {
  const [input, init] = fetchSpy.mock.calls[0]
  const request = new Request(input, init)
  return { url: request.url, method: request.method, headers: request.headers }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('auth', () => {
  const expectRejected = async (authorization: string | null, testEnv: object = env, path = '/jobs/roles') => {
    const fetchSpy = stubOrigin()
    const res = await get(path, { authorization }, testEnv)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    expect(fetchSpy).not.toHaveBeenCalled()
  }

  const bearer = async (claims: object) => `Bearer ${await sign({ exp: nowSeconds() + 3600, ...claims }, env.SUPABASE_JWT_SECRET)}`

  it('rejects the public anon key, which carries no user', async () => {
    await expectRejected(await bearer({ role: 'anon' }))
  })

  it('rejects a signed-in user who is not on the allowlist', async () => {
    await expectRejected(await bearer({ role: 'authenticated', sub: 'user-2' }))
  })

  it('rejects every user while the allowlist is unset', async () => {
    await expectRejected(await bearer({ role: 'authenticated', sub: 'user-1' }), { ...env, ALLOWED_USER_IDS: '' })
  })

  it('rejects a request with no Authorization header', async () => {
    await expectRejected(null)
  })

  it('rejects the same on the single-role route', async () => {
    await expectRejected(null, env, '/jobs/roles/a05000000000000002')
  })

  it('rejects an unauthenticated HEAD, which Hono routes to the GET handler', async () => {
    const fetchSpy = stubOrigin()
    const res = await get('/jobs/roles', { authorization: null, method: 'HEAD' })
    expect(res.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rejects a non-bearer scheme', async () => {
    await expectRejected(`Basic ${await validToken()}`)
  })

  it('rejects a token signed with the wrong secret', async () => {
    await expectRejected(`Bearer ${await sign({ sub: 'user-1', exp: nowSeconds() + 3600 }, 'some-other-secret')}`)
  })

  it('rejects an unsigned (alg none) token', async () => {
    const header = base64Url({ alg: 'none', typ: 'JWT' })
    const payload = base64Url({ sub: 'user-1', exp: nowSeconds() + 3600 })
    await expectRejected(`Bearer ${header}.${payload}.`)
  })

  it('rejects an expired token', async () => {
    await expectRejected(`Bearer ${await sign({ sub: 'user-1', exp: nowSeconds() - 60 }, env.SUPABASE_JWT_SECRET)}`)
  })

  it('rejects a validly signed token with no exp claim', async () => {
    await expectRejected(`Bearer ${await sign({ sub: 'user-1' }, env.SUPABASE_JWT_SECRET)}`)
  })

  it('rejects a malformed token', async () => {
    await expectRejected('Bearer not.a.jwt')
    await expectRejected('Bearer ')
  })

  it('fails closed when the Worker has no JWT secret configured', async () => {
    const token = await validToken()
    await expectRejected(`Bearer ${token}`, { ...env, SUPABASE_JWT_SECRET: '' })
  })

  describe('ES256 tokens (Supabase asymmetric signing keys)', () => {
    const stubJwks = (jwks: Response) => {
      const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
        const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        return target === jwksUrl ? jwks : new Response(rolesBody)
      })
      vi.stubGlobal('fetch', fetchSpy)
      return fetchSpy
    }

    it('accepts a token signed by a key in the project JWKS', async () => {
      const { privateKey, publicKey } = await generateEs256Key()
      stubJwks(await jwksResponse(publicKey))
      const token = await signEs256(privateKey, { sub: 'user-1', role: 'authenticated', exp: nowSeconds() + 3600 })
      const res = await get('/jobs/roles', { authorization: `Bearer ${token}` })
      expect(res.status).toBe(200)
    })

    it('rejects a token signed by a key that is not in the JWKS', async () => {
      const trusted = await generateEs256Key()
      const attacker = await generateEs256Key()
      stubJwks(await jwksResponse(trusted.publicKey))
      const token = await signEs256(attacker.privateKey, { sub: 'user-1', exp: nowSeconds() + 3600 })
      const res = await get('/jobs/roles', { authorization: `Bearer ${token}` })
      expect(res.status).toBe(401)
    })
  })
})

describe('origin request', () => {
  it('requests /roles on the configured origin host over https', async () => {
    const fetchSpy = stubOrigin()
    await get('/jobs/roles')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const call = originCall(fetchSpy)
    expect(call.url).toBe('https://origin.jobs.test/roles')
    expect(call.method).toBe('GET')
  })

  it('requests /roles/:id for a single role', async () => {
    const fetchSpy = stubOrigin()
    await get('/jobs/roles/a05000000000000002')
    expect(originCall(fetchSpy).url).toBe('https://origin.jobs.test/roles/a05000000000000002')
  })

  it('injects the Access service-token headers from the Worker secrets', async () => {
    const fetchSpy = stubOrigin()
    await get('/jobs/roles')
    const { headers } = originCall(fetchSpy)
    expect(headers.get('CF-Access-Client-Id')).toBe(env.CF_ACCESS_CLIENT_ID)
    expect(headers.get('CF-Access-Client-Secret')).toBe(env.CF_ACCESS_CLIENT_SECRET)
  })

  it("does not forward the caller's Supabase token or cookies to the origin", async () => {
    const fetchSpy = stubOrigin()
    const res = await app.request(
      '/jobs/roles',
      { headers: { Authorization: `Bearer ${await validToken()}`, Cookie: 'sb=1', Origin: allowedOrigin } },
      env,
    )
    expect(res.status).toBe(200)
    const { headers } = originCall(fetchSpy)
    expect(headers.get('Authorization')).toBeNull()
    expect(headers.get('Cookie')).toBeNull()
  })

  it('does not forward the query string', async () => {
    const fetchSpy = stubOrigin()
    await get('/jobs/roles?x=1')
    expect(originCall(fetchSpy).url).toBe('https://origin.jobs.test/roles')
  })

  it('rejects a role id the origin would not accept, without calling it', async () => {
    const fetchSpy = stubOrigin()
    for (const id of ['..%2Fhealth', 'a%20b', 'a'.repeat(65)]) {
      const res = await get(`/jobs/roles/${id}`)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'bad_request' })
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each(['CF_ACCESS_CLIENT_ID', 'CF_ACCESS_CLIENT_SECRET', 'JOBS_ORIGIN_HOST'])('fails closed without calling the origin when %s is unset', async (name) => {
    const fetchSpy = stubOrigin()
    const res = await get('/jobs/roles', {}, { ...env, [name]: '' })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'not_configured' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('pass-through', () => {
  it('returns the origin JSON body byte for byte, with its status and content type', async () => {
    stubOrigin()
    const res = await get('/jobs/roles')
    expect(res.status).toBe(200)
    expect(await res.text()).toBe(rolesBody)
    expect(res.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })

  it('passes an origin 404 not_found through unchanged', async () => {
    stubOrigin(() => new Response('{"error":"not_found"}', { status: 404, headers: { 'Content-Type': 'application/json; charset=utf-8' } }))
    const res = await get('/jobs/roles/unknown')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })

  it('answers 502 when the origin is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('connect failed')))
    const res = await get('/jobs/roles')
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'origin_unavailable' })
  })

  it.each([401, 403, 500, 503])('hides an origin %i behind a 502, so Access trouble never looks like a sign-in failure', async (status) => {
    stubOrigin(() => new Response('{"error":"unauthorized"}', { status }))
    const res = await get('/jobs/roles')
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'origin_unavailable' })
  })
})

describe('CORS and methods', () => {
  it('allows https://example.invalid', async () => {
    stubOrigin()
    const res = await get('/jobs/roles', { origin: allowedOrigin })
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(allowedOrigin)
  })

  it.each(['https://evil.example', 'http://localhost:5173', 'https://example.invalid.evil.example'])('does not allow %s', async (origin) => {
    stubOrigin()
    const res = await get('/jobs/roles', { origin })
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('answers the preflight for the allowed origin without auth or an origin call', async () => {
    const fetchSpy = stubOrigin()
    const res = await app.request(
      '/jobs/roles',
      {
        method: 'OPTIONS',
        headers: { Origin: allowedOrigin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
      },
      env,
    )
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(allowedOrigin)
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('GET')
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('sends no allow-origin header on a preflight from another origin', async () => {
    stubOrigin()
    const res = await app.request(
      '/jobs/roles',
      { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } },
      env,
    )
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('answers 405 to %s without calling the origin', async (method) => {
    const fetchSpy = stubOrigin()
    for (const path of ['/jobs/roles', '/jobs/roles/abc']) {
      const res = await get(path, { method })
      expect(res.status).toBe(405)
      expect(res.headers.get('Allow')).toBe('GET')
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('answers 404 to an unknown path, even when signed in', async () => {
    const fetchSpy = stubOrigin()
    const res = await get('/jobs/health')
    expect(res.status).toBe(404)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
