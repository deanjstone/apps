import { beforeEach, describe, expect, it } from 'vitest'
import { db, cacheArticle, getCachedArticle, getAllCachedArticles, type CachedArticle } from './idb'

const article: CachedArticle = {
  supabase_id: 'abc-123',
  url: 'https://example.com/post',
  title: 'A post',
  content_html: '<p>hello</p>',
  saved_at: '2026-01-01T00:00:00.000Z',
}

describe('idb article cache', () => {
  beforeEach(async () => {
    await db.articles.toCollection().delete()
  })

  it('adds a new article when none exists for the supabase id', async () => {
    await cacheArticle(article)

    const cached = await getCachedArticle('abc-123')
    expect(cached).toMatchObject(article)
  })

  it('updates the existing row instead of duplicating it', async () => {
    await cacheArticle(article)
    await cacheArticle({ ...article, title: 'Updated title' })

    const all = await db.articles.where('supabase_id').equals('abc-123').toArray()
    expect(all).toHaveLength(1)
    expect(all[0].title).toBe('Updated title')
  })

  it('returns all cached articles ordered by saved_at descending', async () => {
    await db.articles.add({ ...article, id: 101, supabase_id: 'a', saved_at: '2026-01-01T00:00:00.000Z' })
    await db.articles.add({ ...article, id: 102, supabase_id: 'b', saved_at: '2026-02-01T00:00:00.000Z' })

    const all = await getAllCachedArticles()
    expect(all.map(a => a.supabase_id)).toEqual(['b', 'a'])
  })

  it('returns undefined for an article that was never cached', async () => {
    const cached = await getCachedArticle('does-not-exist')
    expect(cached).toBeUndefined()
  })
})
