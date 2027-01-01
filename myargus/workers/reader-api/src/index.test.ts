import { afterEach, describe, expect, it, vi } from 'vitest'
import { sign } from 'hono/jwt'
import app from './index'

const env = {
  SUPABASE_JWT_SECRET: 'test-secret',
  SUPABASE_URL: 'https://project.supabase.test',
  ENVIRONMENT: 'test',
  ALLOWED_USER_IDS: 'user-1',
}
const jwksUrl = `${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`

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

describe('GET /health', () => {
  it('reports ok', async () => {
    const res = await app.request('/reader/health', {}, env)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})

describe('owner allowlist on /parse', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const parseAs = async (authorization: string, testEnv: object = env) => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => '<html></html>' })
    vi.stubGlobal('fetch', fetchSpy)
    const res = await app.request(
      '/reader/parse',
      {
        method: 'POST',
        headers: new Headers({ 'Content-Type': 'application/json', Authorization: authorization }),
        body: JSON.stringify({ url: 'https://example.com/post' }),
      },
      testEnv,
    )
    return { res, fetchSpy }
  }

  it('refuses a signed-in user who is not on ALLOWED_USER_IDS', async () => {
    const stranger = await sign({ sub: 'user-2', role: 'authenticated', exp: nowSeconds() + 3600 }, env.SUPABASE_JWT_SECRET)
    const { res, fetchSpy } = await parseAs(`Bearer ${stranger}`)
    expect(res.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('refuses the public anon key, a validly signed token with role anon', async () => {
    const anonKey = await sign({ sub: 'user-1', role: 'anon', exp: nowSeconds() + 3600 }, env.SUPABASE_JWT_SECRET)
    const { res, fetchSpy } = await parseAs(`Bearer ${anonKey}`)
    expect(res.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('fails closed when ALLOWED_USER_IDS is unset', async () => {
    const { res, fetchSpy } = await parseAs(`Bearer ${await validToken()}`, { ...env, ALLOWED_USER_IDS: undefined })
    expect(res.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('admits the owner when the allowlist holds several ids', async () => {
    const second = await sign({ sub: 'user-2', role: 'authenticated', exp: nowSeconds() + 3600 }, env.SUPABASE_JWT_SECRET)
    const { res } = await parseAs(`Bearer ${second}`, { ...env, ALLOWED_USER_IDS: 'user-1, user-2' })
    expect(res.status).not.toBe(401)
  })
})

describe('POST /parse', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('bearer token verification', () => {
    const parseWith = async (authorization: string | null, testEnv: object = env) => {
      const fetchSpy = vi.fn().mockResolvedValue({ ok: false, status: 404, statusText: 'Not Found' })
      vi.stubGlobal('fetch', fetchSpy)
      const headers = new Headers({ 'Content-Type': 'application/json' })
      if (authorization !== null) headers.set('Authorization', authorization)
      const res = await app.request(
        '/reader/parse',
        { method: 'POST', headers, body: JSON.stringify({ url: 'https://example.com/post' }) },
        testEnv,
      )
      return { res, fetchSpy }
    }

    const expectRejected = async (authorization: string | null, testEnv: object = env) => {
      const { res, fetchSpy } = await parseWith(authorization, testEnv)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: 'Unauthorized' })
      expect(fetchSpy).not.toHaveBeenCalled()
    }

    it('rejects the literal placeholder token', async () => {
      await expectRejected('Bearer token')
    })

    it('rejects a non-bearer scheme', async () => {
      await expectRejected(`Basic ${await validToken()}`)
    })

    it('rejects a token signed with the wrong secret', async () => {
      const forged = await sign({ sub: 'user-1', exp: nowSeconds() + 3600 }, 'some-other-secret')
      await expectRejected(`Bearer ${forged}`)
    })

    it('rejects an unsigned (alg none) token', async () => {
      const header = base64Url({ alg: 'none', typ: 'JWT' })
      const payload = base64Url({ sub: 'user-1', exp: nowSeconds() + 3600 })
      await expectRejected(`Bearer ${header}.${payload}.`)
    })

    it('rejects a token whose signature was tampered with', async () => {
      const [header, , signature] = (await validToken()).split('.')
      const payload = base64Url({ sub: 'attacker', role: 'service_role', exp: nowSeconds() + 3600 })
      await expectRejected(`Bearer ${header}.${payload}.${signature}`)
    })

    it('rejects a token signed with a different HMAC algorithm', async () => {
      const hs512 = await sign({ sub: 'user-1', exp: nowSeconds() + 3600 }, env.SUPABASE_JWT_SECRET, 'HS512')
      await expectRejected(`Bearer ${hs512}`)
    })

    it('rejects an expired token', async () => {
      const expired = await sign({ sub: 'user-1', exp: nowSeconds() - 60 }, env.SUPABASE_JWT_SECRET)
      await expectRejected(`Bearer ${expired}`)
    })

    it('rejects a validly signed token with no exp claim', async () => {
      const noExp = await sign({ sub: 'user-1' }, env.SUPABASE_JWT_SECRET)
      await expectRejected(`Bearer ${noExp}`)
    })

    it('rejects a malformed token', async () => {
      await expectRejected('Bearer not.a.jwt')
      await expectRejected('Bearer onlyonepart')
      await expectRejected('Bearer ')
    })

    it('fails closed when the Worker has no JWT secret configured', async () => {
      await expectRejected(`Bearer ${await validToken()}`, { ENVIRONMENT: 'test' })
      await expectRejected(`Bearer ${await validToken()}`, { SUPABASE_JWT_SECRET: '', ENVIRONMENT: 'test' })
    })

    describe('ES256 tokens (Supabase asymmetric signing keys)', () => {
      const stubFetch = (jwks: Response) => {
        const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
          const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
          return target === jwksUrl ? jwks : new Response('missing', { status: 404, statusText: 'Not Found' })
        })
        vi.stubGlobal('fetch', fetchSpy)
        return fetchSpy
      }

      const post = (token: string) =>
        app.request(
          '/reader/parse',
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: 'https://example.com/post' }),
          },
          env,
        )

      it('accepts a token signed by a key in the project JWKS', async () => {
        const { privateKey, publicKey } = await generateEs256Key()
        const fetchSpy = stubFetch(await jwksResponse(publicKey))
        const res = await post(await signEs256(privateKey, { sub: 'user-1', role: 'authenticated', exp: nowSeconds() + 3600 }))
        expect(res.status).toBe(502)
        expect(fetchSpy).toHaveBeenCalledWith('https://example.com/post', expect.anything())
      })

      it('rejects a token signed by a key that is not in the JWKS', async () => {
        const trusted = await generateEs256Key()
        const attacker = await generateEs256Key()
        const fetchSpy = stubFetch(await jwksResponse(trusted.publicKey))
        const res = await post(await signEs256(attacker.privateKey, { sub: 'user-1', role: 'authenticated', exp: nowSeconds() + 3600 }))
        expect(res.status).toBe(401)
        expect(fetchSpy).not.toHaveBeenCalledWith('https://example.com/post', expect.anything())
      })

      it('rejects an expired ES256 token', async () => {
        const { privateKey, publicKey } = await generateEs256Key()
        stubFetch(await jwksResponse(publicKey))
        const res = await post(await signEs256(privateKey, { sub: 'user-1', exp: nowSeconds() - 60 }))
        expect(res.status).toBe(401)
      })

      it('rejects an ES256 token when the JWKS cannot be fetched', async () => {
        const { privateKey } = await generateEs256Key()
        stubFetch(new Response('down', { status: 500 }))
        const res = await post(await signEs256(privateKey, { sub: 'user-1', exp: nowSeconds() + 3600 }))
        expect(res.status).toBe(401)
      })
    })

    it('accepts a valid token and proceeds to the request', async () => {
      const { res, fetchSpy } = await parseWith(`Bearer ${await validToken()}`)
      expect(res.status).toBe(502)
      expect(fetchSpy).toHaveBeenCalledTimes(1)
    })
  })

  it('rejects requests without a bearer token', async () => {
    const res = await app.request('/reader/parse', { method: 'POST' }, env)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
  })

  it('rejects invalid JSON bodies', async () => {
    const res = await app.request(
      '/reader/parse',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${await validToken()}`, 'Content-Type': 'application/json' },
        body: 'not json',
      },
      env,
    )
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid JSON body' })
  })

  it('rejects a missing url', async () => {
    const res = await app.request(
      '/reader/parse',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${await validToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
      env,
    )
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Missing url' })
  })

  it('rejects a malformed url', async () => {
    const res = await app.request(
      '/reader/parse',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${await validToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'not-a-url' }),
      },
      env,
    )
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid URL' })
  })

  it('returns a 502 when the upstream fetch fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 404, statusText: 'Not Found' }),
    )

    const res = await app.request(
      '/reader/parse',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${await validToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/post' }),
      },
      env,
    )
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'Fetch failed: 404 Not Found' })
  })

  it('returns a 502 when the network request throws', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('DNS failure')))

    const res = await app.request(
      '/reader/parse',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${await validToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/post' }),
      },
      env,
    )
    expect(res.status).toBe(502)
    const body = (await res.json()) as { error: string }
    expect(body.error).toContain('Network error')
  })

  it('parses a fetched article and returns extracted metadata', async () => {
    const html = `<!DOCTYPE html>
      <html>
        <head>
          <title>My Article</title>
          <meta name="author" content="Jane Doe" />
        </head>
        <body>
          <article>
            <h1>My Article</h1>
            <p>${'This is the article body. '.repeat(30)}</p>
          </article>
        </body>
      </html>`
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve(html) }),
    )

    const res = await app.request(
      '/reader/parse',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${await validToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/post' }),
      },
      env,
    )

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      title: string | null
      word_count: number
      reading_time_mins: number
      content_text: string
    }
    expect(body.title).toBe('My Article')
    expect(body.word_count).toBeGreaterThan(0)
    expect(body.reading_time_mins).toBeGreaterThanOrEqual(1)
    expect(body.content_text).toContain('This is the article body.')
  })
})
