import { afterEach, describe, expect, it, vi } from 'vitest'
import { sign } from 'hono/jwt'
import app from './index'

const env = {
  SUPABASE_JWT_SECRET: 'test-secret',
  SUPABASE_URL: 'https://project.supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  ENVIRONMENT: 'test',
  ALLOWED_USER_IDS: 'user-1',
}

const nowSeconds = () => Math.floor(Date.now() / 1000)
const userToken = () => sign({ sub: 'user-1', role: 'authenticated', exp: nowSeconds() + 3600 }, env.SUPABASE_JWT_SECRET)

const TOKEN = 'rdr_test-token-value'

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const ARTICLE_HTML = `<!DOCTYPE html>
  <html>
    <head><title>Share sheet article</title></head>
    <body><article><h1>Share sheet article</h1><p>${'Body text here. '.repeat(30)}</p></article></body>
  </html>`

type Recorded = { url: string; init: RequestInit | undefined; body: unknown }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function stubSupabase(options: {
  tokenRows?: unknown[]
  articleRow?: Record<string, unknown>
  html?: string
  htmlStatus?: number
  touch?: () => Promise<Response>
}) {
  const requests: Recorded[] = []
  const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    requests.push({ url, init, body })

    if (url === 'https://example.com/post') {
      const status = options.htmlStatus ?? 200
      return status === 200
        ? new Response(options.html ?? ARTICLE_HTML, { status })
        : new Response('missing', { status, statusText: 'Not Found' })
    }
    if (url.includes('/rest/v1/api_tokens?token_hash=')) {
      return json(options.tokenRows ?? [])
    }
    if (url.includes('/rest/v1/api_tokens?id=eq.')) {
      return options.touch ? options.touch() : new Response(null, { status: 204 })
    }
    if (url.includes('/rest/v1/labels?')) {
      return json([{ id: 'label-1', user_id: 'user-1', name: 'Book A' }])
    }
    if (url.includes('/rest/v1/article_labels?')) {
      return new Response(null, { status: 201 })
    }
    if (url.includes('/rest/v1/articles?')) {
      return json([
        options.articleRow ?? {
          id: 'article-1',
          url: 'https://example.com/post',
          title: 'Share sheet article',
          saved_at: '2026-12-12T00:00:00Z',
        },
      ])
    }
    throw new Error(`unexpected fetch: ${url}`)
  })
  vi.stubGlobal('fetch', fetchSpy)
  return { fetchSpy, requests }
}

const save = (authorization: string | null, body: unknown = { url: 'https://example.com/post' }) => {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (authorization !== null) headers.set('Authorization', authorization)
  return app.request('/reader/save', { method: 'POST', headers, body: JSON.stringify(body) }, env)
}

describe('POST /save', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('rejects a request with no token', async () => {
    const { fetchSpy } = stubSupabase({})
    const res = await save(null)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rejects an unknown token', async () => {
    const { fetchSpy } = stubSupabase({ tokenRows: [] })
    const res = await save(`Bearer ${TOKEN}`)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    expect(fetchSpy).not.toHaveBeenCalledWith('https://example.com/post', expect.anything())
  })

  it('looks the token up by digest and skips revoked rows', async () => {
    const { requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    await save(`Bearer ${TOKEN}`)
    const lookup = requests.find((r) => r.url.includes('/rest/v1/api_tokens?token_hash='))
    expect(lookup?.url).toContain(`token_hash=eq.${await sha256Hex(TOKEN)}`)
    expect(lookup?.url).toContain('revoked_at=is.null')
  })

  it('rejects a revoked token', async () => {
    // The lookup filters revoked_at, so a revoked token has no row to match.
    const { fetchSpy } = stubSupabase({ tokenRows: [] })
    const res = await save(`Bearer ${TOKEN}`)
    expect(res.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalledWith('https://example.com/post', expect.anything())
  })

  it('extracts and saves with a good token', async () => {
    const { requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    const res = await save(`Bearer ${TOKEN}`)

    expect(res.status).toBe(200)
    const body = (await res.json()) as { article: { id: string; title: string } }
    expect(body.article.id).toBe('article-1')
    expect(body.article.title).toBe('Share sheet article')

    const upsert = requests.find((r) => r.url.includes('/rest/v1/articles?'))
    expect(upsert?.url).toContain('on_conflict=user_id,url')
    expect(upsert?.init?.method).toBe('POST')
    const headers = new Headers(upsert?.init?.headers)
    expect(headers.get('Prefer')).toContain('resolution=merge-duplicates')
    expect(headers.get('Content-Profile')).toBe('reader')
    expect(headers.get('apikey')).toBe(env.SUPABASE_SERVICE_ROLE_KEY)

    expect(upsert?.body).toMatchObject({
      user_id: 'user-1',
      url: 'https://example.com/post',
      title: 'Share sheet article',
    })
  })

  it('never sends state columns, so a re-save keeps progress, tags and highlights', async () => {
    const { requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    await save(`Bearer ${TOKEN}`)
    await save(`Bearer ${TOKEN}`)

    const upserts = requests.filter((r) => r.url.includes('/rest/v1/articles?'))
    expect(upserts).toHaveLength(2)
    for (const upsert of upserts) {
      expect(upsert.body).not.toHaveProperty('saved_at')
      expect(upsert.body).not.toHaveProperty('reading_progress')
      expect(upsert.body).not.toHaveProperty('read_at')
      expect(upsert.body).not.toHaveProperty('is_archived')
      expect(upsert.body).not.toHaveProperty('is_favorite')
    }
    expect(upserts[1].body).toEqual(upserts[0].body)
  })

  it('refuses a signed-in Supabase user who is not on the owner allowlist', async () => {
    const { fetchSpy } = stubSupabase({})
    const stranger = await sign({ sub: 'user-2', role: 'authenticated', exp: nowSeconds() + 3600 }, env.SUPABASE_JWT_SECRET)
    const res = await save(`Bearer ${stranger}`)
    expect(res.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('refuses a save token whose owner is not on the allowlist', async () => {
    const { fetchSpy } = stubSupabase({ tokenRows: [{ id: 'token-2', user_id: 'user-2' }] })
    const res = await save(`Bearer ${TOKEN}`)
    expect(res.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalledWith('https://example.com/post', expect.anything())
    expect(fetchSpy.mock.calls.some(([input]) => String(input).includes('/rest/v1/articles?'))).toBe(false)
  })

  it('saves with a signed-in Supabase session, as the paste dialog does', async () => {
    const { requests } = stubSupabase({})
    const res = await save(`Bearer ${await userToken()}`)

    expect(res.status).toBe(200)
    expect(requests.some((r) => r.url.includes('/rest/v1/api_tokens?'))).toBe(false)
    const upsert = requests.find((r) => r.url.includes('/rest/v1/articles?'))
    expect(upsert?.body).toMatchObject({ user_id: 'user-1' })
  })

  it('does not accept a save token on /parse: it can only save', async () => {
    const { fetchSpy } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    const res = await app.request(
      '/reader/parse',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/post' }),
      },
      env,
    )
    expect(res.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('answers 502 when extraction fails, and saves nothing', async () => {
    const { requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }], htmlStatus: 404 })
    const res = await save(`Bearer ${TOKEN}`)
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'Fetch failed: 404 Not Found' })
    expect(requests.some((r) => r.url.includes('/rest/v1/articles?'))).toBe(false)
  })

  it('rejects a bad body before fetching the article', async () => {
    const { fetchSpy } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })

    const missing = await save(`Bearer ${TOKEN}`, {})
    expect(missing.status).toBe(400)
    expect(await missing.json()).toEqual({ error: 'Missing url' })

    const invalid = await save(`Bearer ${TOKEN}`, { url: 'not-a-url' })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toEqual({ error: 'Invalid URL' })

    expect(fetchSpy).not.toHaveBeenCalledWith('https://example.com/post', expect.anything())
  })

  it('fails closed when the Worker has no service-role key', async () => {
    const { fetchSpy } = stubSupabase({})
    const res = await app.request(
      '/reader/save',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/post' }),
      },
      { SUPABASE_URL: env.SUPABASE_URL, ENVIRONMENT: 'test' },
    )
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Save is not configured' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

const CHAPTER = {
  url: 'https://example.com/book-a/chapter-1',
  title: 'Chapter 1: The Start',
  content: '# Chapter 1\n\nThe first paragraph of the chapter.\n\nA second paragraph.',
  book: 'Book A',
}

describe('POST /save with a chapter', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('saves title and Markdown content without fetching the URL', async () => {
    const { fetchSpy, requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    const res = await save(`Bearer ${TOKEN}`, CHAPTER)

    expect(res.status).toBe(200)
    expect(fetchSpy).not.toHaveBeenCalledWith(CHAPTER.url, expect.anything())
    expect(requests.some((r) => r.url.startsWith(CHAPTER.url))).toBe(false)

    const upsert = requests.find((r) => r.url.includes('/rest/v1/articles?'))
    expect(upsert?.body).toMatchObject({ user_id: 'user-1', url: CHAPTER.url, title: CHAPTER.title })
    const contentHtml = (upsert?.body as { content_html: string }).content_html
    expect(contentHtml).toContain('The first paragraph of the chapter.')
    expect(contentHtml).toContain('A second paragraph.')
  })

  it('sanitises the Markdown the same way fetched articles are', async () => {
    const { requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    await save(`Bearer ${TOKEN}`, {
      ...CHAPTER,
      content: 'Safe text.\n\n<script>window.stolen = document.cookie</script>\n\n<iframe src="https://evil.example"></iframe>',
    })

    const upsert = requests.find((r) => r.url.includes('/rest/v1/articles?'))
    const contentHtml = (upsert?.body as { content_html: string }).content_html
    expect(contentHtml).toContain('Safe text.')
    expect(contentHtml).not.toMatch(/<script/i)
    expect(contentHtml).not.toMatch(/<iframe/i)
  })

  it('stores the book as a label on the article, so the tag filter lists it', async () => {
    const { requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    await save(`Bearer ${TOKEN}`, CHAPTER)

    const label = requests.find((r) => r.url.includes('/rest/v1/labels?'))
    expect(label?.url).toContain('on_conflict=user_id,name')
    expect(label?.body).toMatchObject({ user_id: 'user-1', name: 'Book A' })
    expect(new Headers(label?.init?.headers).get('Prefer')).toContain('resolution=merge-duplicates')

    const link = requests.find((r) => r.url.includes('/rest/v1/article_labels?'))
    expect(link?.body).toEqual([{ article_id: 'article-1', label_id: 'label-1' }])
    expect(new Headers(link?.init?.headers).get('Prefer')).toContain('resolution=ignore-duplicates')
  })

  it('re-saving the same URL updates in place and never sends state columns', async () => {
    const { requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    await save(`Bearer ${TOKEN}`, CHAPTER)
    await save(`Bearer ${TOKEN}`, CHAPTER)

    const upserts = requests.filter((r) => r.url.includes('/rest/v1/articles?'))
    expect(upserts).toHaveLength(2)
    expect(upserts[1].url).toContain('on_conflict=user_id,url')
    expect(new Headers(upserts[1].init?.headers).get('Prefer')).toContain('resolution=merge-duplicates')
    for (const upsert of upserts) {
      expect(upsert.body).not.toHaveProperty('saved_at')
      expect(upsert.body).not.toHaveProperty('reading_progress')
      expect(upsert.body).not.toHaveProperty('read_at')
      expect(upsert.body).not.toHaveProperty('is_archived')
      expect(upsert.body).not.toHaveProperty('is_favorite')
    }
  })

  it('saves a chapter with a signed-in Supabase session', async () => {
    const { requests } = stubSupabase({})
    const res = await save(`Bearer ${await userToken()}`, CHAPTER)

    expect(res.status).toBe(200)
    const upsert = requests.find((r) => r.url.includes('/rest/v1/articles?'))
    expect(upsert?.body).toMatchObject({ user_id: 'user-1' })
  })

  it('rejects a bad token before touching the body', async () => {
    const { fetchSpy } = stubSupabase({ tokenRows: [] })
    const res = await save(`Bearer ${TOKEN}`, CHAPTER)
    expect(res.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining('/rest/v1/articles?'), expect.anything())
  })

  it.each([
    ['title', { title: undefined }, 'Missing title'],
    ['title', { title: '   ' }, 'Missing title'],
    ['content', { content: undefined }, 'Missing content'],
    ['content', { content: '  \n ' }, 'Missing content'],
    ['book', { book: undefined }, 'Missing book'],
  ])('rejects a chapter with a missing %s and saves nothing', async (_field, override, error) => {
    const { fetchSpy, requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    const res = await save(`Bearer ${TOKEN}`, { ...CHAPTER, ...override })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error })
    expect(fetchSpy).not.toHaveBeenCalledWith(CHAPTER.url, expect.anything())
    expect(requests.some((r) => r.url.includes('/rest/v1/articles?'))).toBe(false)
  })

  it('rejects content over the size limit with 413 and saves nothing', async () => {
    const { requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    const res = await save(`Bearer ${TOKEN}`, { ...CHAPTER, content: 'a'.repeat(512 * 1024 + 1) })
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Content too large' })
    expect(requests.some((r) => r.url.includes('/rest/v1/articles?'))).toBe(false)
  })

  it('accepts content at exactly the size limit', async () => {
    const { requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    const res = await save(`Bearer ${TOKEN}`, { ...CHAPTER, content: 'a'.repeat(512 * 1024) })
    expect(res.status).toBe(200)
    expect(requests.some((r) => r.url.includes('/rest/v1/articles?'))).toBe(true)
  })

  it('keeps URL-only saves fetching the article', async () => {
    const { fetchSpy } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    await save(`Bearer ${TOKEN}`, { url: 'https://example.com/post' })
    expect(fetchSpy).toHaveBeenCalledWith('https://example.com/post', expect.anything())
  })
})

const saveWithContext = (waitUntil: (promise: Promise<unknown>) => void, authorization: string) =>
  app.request(
    '/reader/save',
    {
      method: 'POST',
      headers: new Headers({ Authorization: authorization, 'Content-Type': 'application/json' }),
      body: JSON.stringify({ url: 'https://example.com/post' }),
    },
    env,
    { waitUntil, passThroughOnException: vi.fn(), props: {} },
  )

describe('POST /save token touch', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('does not hold the save up while the touch is pending', async () => {
    stubSupabase({
      tokenRows: [{ id: 'token-1', user_id: 'user-1' }],
      touch: () => new Promise<Response>(() => {}),
    })
    const res = await save(`Bearer ${TOKEN}`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { article: { id: string } }
    expect(body.article.id).toBe('article-1')
  })

  it('hands the touch to waitUntil when the Worker has an execution context', async () => {
    const { requests } = stubSupabase({ tokenRows: [{ id: 'token-1', user_id: 'user-1' }] })
    const waitUntil = vi.fn()
    const res = await saveWithContext(waitUntil, `Bearer ${TOKEN}`)

    expect(res.status).toBe(200)
    expect(waitUntil).toHaveBeenCalledTimes(1)
    const touch: unknown = waitUntil.mock.calls[0][0]
    expect(touch).toBeInstanceOf(Promise)
    await touch
    expect(requests.some((r) => r.url.includes('/rest/v1/api_tokens?id=eq.token-1') && r.init?.method === 'PATCH')).toBe(true)
  })

  it('still answers 200 when the touch rejects, and the waitUntil promise resolves', async () => {
    stubSupabase({
      tokenRows: [{ id: 'token-1', user_id: 'user-1' }],
      touch: () => Promise.reject(new Error('network down')),
    })
    const waitUntil = vi.fn()
    const res = await saveWithContext(waitUntil, `Bearer ${TOKEN}`)

    expect(res.status).toBe(200)
    await expect(waitUntil.mock.calls[0][0]).resolves.toBeUndefined()
  })

  it('makes no touch for an unknown token', async () => {
    const { requests } = stubSupabase({ tokenRows: [] })
    const waitUntil = vi.fn()
    const res = await saveWithContext(waitUntil, `Bearer ${TOKEN}`)

    expect(res.status).toBe(401)
    expect(requests.some((r) => r.url.includes('/rest/v1/api_tokens?id=eq.'))).toBe(false)
    expect(waitUntil).not.toHaveBeenCalled()
  })
})
