import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveUrl } from './reader-api'

const SAVED = {
  id: 'article-1',
  url: 'https://example.com/post',
  title: 'Title',
  author: null,
  description: null,
  content_html: '<p>hi</p>',
  word_count: 1,
  reading_time_mins: 1,
  saved_at: '2026-12-12T00:00:00Z',
  site_name: null,
  cover_image_url: null,
  published_at: null,
  reading_progress: 0,
  read_at: null,
  is_archived: false,
  is_favorite: false,
}

describe('saveUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('posts the url to the save endpoint and returns the stored article', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ article: SAVED }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await saveUrl('https://example.com/post', 'token-123')

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.invalid/reader/save',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-123',
        }),
        body: JSON.stringify({ url: 'https://example.com/post' }),
      }),
    )
    expect(result).toEqual(SAVED)
  })

  it('throws the server error message when the save fails', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      text: () => Promise.resolve(JSON.stringify({ error: 'Fetch failed: 404 Not Found' })),
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(saveUrl('https://example.com/post', 'token-123')).rejects.toThrow(
      'Save failed (502): Fetch failed: 404 Not Found',
    )
  })

  it('falls back to the raw body when the error is not JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: () => Promise.resolve('boom'),
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(saveUrl('https://example.com/post', 'token-123')).rejects.toThrow('Save failed (500): boom')
  })
})
