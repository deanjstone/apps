import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, cacheArticle, getAllCachedArticles, getCachedArticle } from './idb'
import { PREFETCH_LIMIT, prefetchUnreadArticles } from './prefetch'

const REQUEST = {
  supabaseUrl: 'https://example.supabase.co',
  anonKey: 'anon-public-key',
  token: 'user-jwt-token',
}

function makeRemoteArticle(id: string, savedAt: string) {
  return {
    id,
    url: `https://news.example.com/${id}`,
    title: `Title ${id}`,
    author: 'Author',
    description: `Summary ${id}`,
    word_count: 420,
    reading_time_mins: 2,
    reading_progress: 0,
    saved_at: savedAt,
    read_at: null,
    is_archived: false,
    is_favorite: false,
    site_name: 'News',
    cover_image_url: null,
    published_at: '2026-12-01T00:00:00Z',
    content_html: `<p>Body for ${id}</p>`,
  }
}

// Answers the id list with ids only and the body request with the rows it names, a fresh Response each time.
function serve(articles: ReturnType<typeof makeRemoteArticle>[]) {
  return vi.fn<typeof fetch>(async (input) => {
    const params = new URL(input as string).searchParams
    if (params.get('select') === 'id') return Response.json(articles.map(({ id }) => ({ id })))
    const wanted = params.get('id')!.slice('in.('.length, -1).split(',')
    return Response.json(articles.filter(({ id }) => wanted.includes(id)))
  })
}

function makeRemoteArticles(count: number) {
  return Array.from({ length: count }, (_, index) =>
    makeRemoteArticle(`a${index + 1}`, `2026-12-${String(28 - index).padStart(2, '0')}T10:00:00Z`),
  )
}

const requestedUrls = (fetchMock: ReturnType<typeof serve>) =>
  fetchMock.mock.calls.map(([url]) => new URL(url as string))

describe('prefetchUnreadArticles', () => {
  beforeEach(async () => {
    await db.articles.toCollection().delete()
  })

  it('downloads unread articles with anonKey as apikey and user token as bearer', async () => {
    const articles = [
      makeRemoteArticle('a1', '2026-12-12T10:00:00Z'),
      makeRemoteArticle('a2', '2026-12-11T10:00:00Z'),
    ]
    const fetchMock = serve(articles)

    const result = await prefetchUnreadArticles(REQUEST, fetchMock)

    expect(result).toEqual({ cached: 2, skipped: 0, ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const [list, bodies] = requestedUrls(fetchMock)
    for (const parsed of [list, bodies]) {
      expect(parsed.origin).toBe('https://example.supabase.co')
      expect(parsed.pathname).toBe('/rest/v1/articles')
      expect(parsed.searchParams.get('order')).toBe('saved_at.desc')
      expect(parsed.searchParams.has('schema')).toBe(false)
    }
    expect(list.searchParams.get('select')).toBe('id')
    expect(list.searchParams.get('is_archived')).toBe('eq.false')
    expect(list.searchParams.get('read_at')).toBe('is.null')
    expect(list.searchParams.get('limit')).toBe(String(PREFETCH_LIMIT))
    expect(bodies.searchParams.get('select')).toContain('content_html')
    expect(bodies.searchParams.get('id')).toBe('in.(a1,a2)')

    for (const [, init] of fetchMock.mock.calls) {
      const headers = init?.headers as Record<string, string>
      expect(headers.apikey).toBe('anon-public-key')
      expect(headers.Authorization).toBe('Bearer user-jwt-token')
      expect(headers['Accept-Profile']).toBe('reader')
    }

    const cachedA1 = await getCachedArticle('a1')
    expect(cachedA1).toMatchObject({
      supabase_id: 'a1',
      title: 'Title a1',
      content_html: '<p>Body for a1</p>',
      author: 'Author',
      reading_time_mins: 2,
      site_name: 'News',
    })
    const all = await getAllCachedArticles()
    expect(all.map((a) => a.supabase_id)).toEqual(['a1', 'a2'])
  })

  it('skips articles that are already cached without duplicating them', async () => {
    await cacheArticle({
      supabase_id: 'a1',
      url: 'https://news.example.com/a1',
      title: 'Already cached',
      content_html: '<p>Original cached body</p>',
      saved_at: '2026-12-12T10:00:00Z',
    })

    const articles = [
      makeRemoteArticle('a1', '2026-12-12T10:00:00Z'),
      makeRemoteArticle('a2', '2026-12-11T10:00:00Z'),
    ]
    const fetchMock = serve(articles)

    const result = await prefetchUnreadArticles(REQUEST, fetchMock)

    expect(result).toEqual({ cached: 1, skipped: 1, ok: true })
    const all = await db.articles.toArray()
    expect(all).toHaveLength(2)
    expect((await getCachedArticle('a1'))?.content_html).toBe('<p>Original cached body</p>')
    expect((await getCachedArticle('a2'))?.content_html).toBe('<p>Body for a2</p>')
  })

  it('returns ok: false and leaves cache untouched on non-OK HTTP response', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(
      async () => new Response('Unauthorized', { status: 401 }),
    )

    const result = await prefetchUnreadArticles(REQUEST, fetchMock)

    expect(result).toEqual({ cached: 0, skipped: 0, ok: false })
    expect(await db.articles.toArray()).toHaveLength(0)
  })

  it('returns ok: false and does not throw when fetch rejects', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'))

    const result = await prefetchUnreadArticles(REQUEST, fetchMock)

    expect(result).toEqual({ cached: 0, skipped: 0, ok: false })
    expect(await db.articles.toArray()).toHaveLength(0)
  })

  it('makes one request, without bodies, when every listed article is cached', async () => {
    const articles = makeRemoteArticles(PREFETCH_LIMIT)
    await prefetchUnreadArticles(REQUEST, serve(articles))
    const fetchMock = serve(articles)

    const result = await prefetchUnreadArticles(REQUEST, fetchMock)

    expect(result).toEqual({ cached: 0, skipped: PREFETCH_LIMIT, ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('content_html')
  })

  it('requests the body of only the missing article', async () => {
    const articles = makeRemoteArticles(PREFETCH_LIMIT)
    await prefetchUnreadArticles(REQUEST, serve(articles.filter(({ id }) => id !== 'a7')))
    const fetchMock = serve(articles)

    const result = await prefetchUnreadArticles(REQUEST, fetchMock)

    expect(result).toEqual({ cached: 1, skipped: PREFETCH_LIMIT - 1, ok: true })
    expect(requestedUrls(fetchMock)[1].searchParams.get('id')).toBe('in.(a7)')
  })

  it('refetches a cached article whose body is empty', async () => {
    await cacheArticle({
      supabase_id: 'a1',
      url: 'https://news.example.com/a1',
      title: 'Pasted',
      content_html: '',
      saved_at: '2026-12-12T10:00:00Z',
      author: null,
      description: null,
      word_count: null,
      reading_time_mins: null,
      reading_progress: 0,
      read_at: null,
      is_archived: false,
      is_favorite: false,
      site_name: null,
      cover_image_url: null,
      published_at: null,
    })
    const fetchMock = serve([makeRemoteArticle('a1', '2026-12-12T10:00:00Z')])

    const result = await prefetchUnreadArticles(REQUEST, fetchMock)

    expect(result).toEqual({ cached: 1, skipped: 0, ok: true })
    expect(requestedUrls(fetchMock)[1].searchParams.get('id')).toBe('in.(a1)')
    expect((await getCachedArticle('a1'))?.content_html).toBe('<p>Body for a1</p>')
  })

  it('stores every listed article into an empty cache', async () => {
    const fetchMock = serve(makeRemoteArticles(PREFETCH_LIMIT))

    const result = await prefetchUnreadArticles(REQUEST, fetchMock)

    expect(result).toEqual({ cached: PREFETCH_LIMIT, skipped: 0, ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(await db.articles.count()).toBe(PREFETCH_LIMIT)
  })

  it('returns ok: false and leaves the cache alone when the body request fails', async () => {
    await prefetchUnreadArticles(REQUEST, serve([makeRemoteArticle('a1', '2026-12-12T10:00:00Z')]))
    const before = await db.articles.toArray()
    const fetchMock = vi.fn<typeof fetch>(async (input) =>
      new URL(input as string).searchParams.get('select') === 'id'
        ? Response.json([{ id: 'a1' }, { id: 'a2' }])
        : new Response('Server error', { status: 500 }),
    )

    const result = await prefetchUnreadArticles(REQUEST, fetchMock)

    expect(result).toEqual({ cached: 0, skipped: 0, ok: false })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(await db.articles.toArray()).toEqual(before)
  })
})
