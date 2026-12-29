import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryBuilder, createSupabaseMockSequence } from '../test/mockSupabase'

const cacheArticleMock = vi.fn()
const getAllCachedArticlesMock = vi.fn()
vi.mock('../lib/idb', () => ({
  cacheArticle: (...args: unknown[]) => cacheArticleMock(...args),
  getAllCachedArticles: (...args: unknown[]) => getAllCachedArticlesMock(...args),
}))

let supabaseMock: ReturnType<typeof createSupabaseMockSequence>
vi.mock('../lib/supabase', () => ({
  get supabase() {
    return supabaseMock
  },
}))

import { useArticles } from './useArticles'

describe('useArticles', () => {
  beforeEach(() => {
    cacheArticleMock.mockReset()
    getAllCachedArticlesMock.mockReset().mockResolvedValue([])
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
  })

  afterEach(() => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
  })

  it('loads articles on mount and applies the unread filter by default', async () => {
    const listBuilder = createQueryBuilder({ data: [{ id: '1' }], error: null })
    supabaseMock = createSupabaseMockSequence([listBuilder])

    const { result } = renderHook(() => useArticles())

    expect(result.current.loading).toBe(true)

    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(supabaseMock.schema).toHaveBeenCalledWith('reader')
    expect(listBuilder.eq).toHaveBeenCalledWith('is_archived', false)
    expect(listBuilder.is).toHaveBeenCalledWith('read_at', null)
    expect(result.current.articles).toEqual([{ id: '1' }])
  })

  it('surfaces the error message when the fetch fails', async () => {
    const failingBuilder = createQueryBuilder({ data: null, error: { message: 'network down' } })
    supabaseMock = createSupabaseMockSequence([failingBuilder])

    const { result } = renderHook(() => useArticles())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('network down')
    expect(result.current.articles).toEqual([])
  })

  it('caches the article the Worker saved and refetches the list', async () => {
    const initialList = createQueryBuilder({ data: [], error: null })
    const refetchList = createQueryBuilder({ data: [{ id: 'new-id' }], error: null })
    supabaseMock = createSupabaseMockSequence([initialList, refetchList])

    const { result } = renderHook(() => useArticles())
    await waitFor(() => expect(result.current.loading).toBe(false))

    const saved = {
      id: 'new-id',
      url: 'https://example.com',
      title: 'Title',
      content_html: '<p>hi</p>',
      saved_at: '2026-12-12T00:00:00Z',
    } as never

    await act(async () => {
      await result.current.rememberSavedArticle(saved)
    })

    expect(cacheArticleMock).toHaveBeenCalledWith(
      expect.objectContaining({ supabase_id: 'new-id', url: 'https://example.com', saved_at: '2026-12-12T00:00:00Z' }),
    )
    await waitFor(() => expect(result.current.articles).toEqual([{ id: 'new-id' }]))
  })

  it('removes an archived article from local state without waiting for a refetch', async () => {
    const initialList = createQueryBuilder({ data: [{ id: '1' }, { id: '2' }], error: null })
    const archiveBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([initialList, archiveBuilder])

    const { result } = renderHook(() => useArticles())
    await waitFor(() => expect(result.current.articles).toHaveLength(2))

    await act(async () => {
      await result.current.archiveArticle('1')
    })

    expect(archiveBuilder.update).toHaveBeenCalledWith({ is_archived: true })
    expect(archiveBuilder.eq).toHaveBeenCalledWith('id', '1')
    expect(result.current.articles.map(a => a.id)).toEqual(['2'])
  })

  it('toggles favorite status locally', async () => {
    const initialList = createQueryBuilder({ data: [{ id: '1', is_favorite: false }], error: null })
    const toggleBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([initialList, toggleBuilder])

    const { result } = renderHook(() => useArticles())
    await waitFor(() => expect(result.current.articles).toHaveLength(1))

    await act(async () => {
      await result.current.toggleFavorite('1', false)
    })

    expect(toggleBuilder.update).toHaveBeenCalledWith({ is_favorite: true })
    expect(result.current.articles[0].is_favorite).toBe(true)
  })

  it('filters articles by labelId with one embedded article_labels query', async () => {
    const articlesBuilder = createQueryBuilder({
      data: [
        { id: 'a1', article_labels: [{ label_id: 'label-1' }] },
        { id: 'a3', article_labels: [{ label_id: 'label-1' }] },
      ],
      error: null,
    })
    supabaseMock = createSupabaseMockSequence([articlesBuilder])

    const { result } = renderHook(() => useArticles('unread', 'label-1'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
    expect(supabaseMock.from).toHaveBeenCalledWith('articles')
    expect(articlesBuilder.select).toHaveBeenCalledWith(expect.stringContaining('article_labels!inner(label_id)'))
    expect(articlesBuilder.eq).toHaveBeenCalledWith('article_labels.label_id', 'label-1')
    expect(articlesBuilder.in).not.toHaveBeenCalled()
    expect(result.current.articles).toEqual([{ id: 'a1' }, { id: 'a3' }])
  })

  it('returns an empty list and no error when no articles match the selected label', async () => {
    const articlesBuilder = createQueryBuilder({ data: [], error: null })
    supabaseMock = createSupabaseMockSequence([articlesBuilder])

    const { result } = renderHook(() => useArticles('unread', 'label-empty'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
    expect(supabaseMock.from).toHaveBeenCalledWith('articles')
    expect(result.current.error).toBeNull()
    expect(result.current.articles).toEqual([])
  })

  it('shows the label query error and does not fall back to cached articles', async () => {
    const failingBuilder = createQueryBuilder({ data: null, error: { message: 'permission denied' } })
    supabaseMock = createSupabaseMockSequence([failingBuilder])
    getAllCachedArticlesMock.mockResolvedValue([
      {
        supabase_id: 'cached-1',
        url: 'https://example.com/cached-1',
        title: 'Cached, ignores labels',
        content_html: '<p>Body</p>',
        saved_at: '2026-12-12T10:00:00Z',
      },
    ])

    const { result } = renderHook(() => useArticles('unread', 'label-1'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('permission denied')
    expect(getAllCachedArticlesMock).not.toHaveBeenCalled()
    expect(result.current.articles).toEqual([])
  })

  it('keeps the article_labels embed out of the articles in state', async () => {
    const articlesBuilder = createQueryBuilder({
      data: [{ id: 'a1', title: 'Labelled', article_labels: [{ label_id: 'label-1' }] }],
      error: null,
    })
    supabaseMock = createSupabaseMockSequence([articlesBuilder])

    const { result } = renderHook(() => useArticles('unread', 'label-1'))

    await waitFor(() => expect(result.current.articles).toHaveLength(1))
    expect(result.current.articles[0]).toEqual({ id: 'a1', title: 'Labelled' })
    expect(result.current.articles[0]).not.toHaveProperty('article_labels')
  })

  it('lists cached unread articles directly when offline without calling Supabase', async () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false })
    const listBuilder = createQueryBuilder({ data: [], error: null })
    supabaseMock = createSupabaseMockSequence([listBuilder])
    getAllCachedArticlesMock.mockResolvedValue([
      {
        supabase_id: 'offline-1',
        url: 'https://example.com/offline-1',
        title: 'Unread offline',
        content_html: '<p>Hello</p>',
        saved_at: '2026-12-12T10:00:00Z',
        is_archived: false,
        read_at: null,
        reading_time_mins: 4,
      },
      {
        supabase_id: 'offline-archived',
        url: 'https://example.com/archived',
        title: 'Archived offline',
        content_html: '<p>Old</p>',
        saved_at: '2026-12-11T10:00:00Z',
        is_archived: true,
        read_at: null,
      },
    ])

    const { result } = renderHook(() => useArticles('unread'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(supabaseMock.from).not.toHaveBeenCalled()
    expect(result.current.error).toBeNull()
    expect(result.current.articles.map((a) => a.id)).toEqual(['offline-1'])
  })

  it('falls back to cached articles when the network request fails', async () => {
    const failingBuilder = createQueryBuilder({ data: null, error: { message: 'Failed to fetch' } })
    supabaseMock = createSupabaseMockSequence([failingBuilder])
    getAllCachedArticlesMock.mockResolvedValue([
      {
        supabase_id: 'cached-1',
        url: 'https://example.com/cached-1',
        title: 'Cached fallback',
        content_html: '<p>Body</p>',
        saved_at: '2026-12-12T10:00:00Z',
      },
    ])

    const { result } = renderHook(() => useArticles('unread'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBeNull()
    expect(result.current.articles.map((a) => a.id)).toEqual(['cached-1'])
  })

  it('skips archive, favorite and delete writes when offline', async () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false })
    const mutationBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([mutationBuilder])
    getAllCachedArticlesMock.mockResolvedValue([
      {
        supabase_id: 'offline-1',
        url: 'https://example.com/offline-1',
        title: 'Unread offline',
        content_html: '<p>Hello</p>',
        saved_at: '2026-12-12T10:00:00Z',
      },
    ])

    const { result } = renderHook(() => useArticles('unread'))
    await waitFor(() => expect(result.current.articles).toHaveLength(1))

    await act(async () => {
      await result.current.archiveArticle('offline-1')
      await result.current.toggleFavorite('offline-1', false)
      await result.current.deleteArticle('offline-1')
    })

    expect(supabaseMock.from).not.toHaveBeenCalled()
    expect(result.current.articles).toHaveLength(1)
  })
})
