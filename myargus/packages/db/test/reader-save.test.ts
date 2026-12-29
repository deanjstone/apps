import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ID, OWNER, runAs, seedFixture } from './rls-matrix'
import { createMigratedDb } from './supabase-pglite'

// The save contract: workers/reader-api upserts with
// `on_conflict=user_id,url` and sends only extraction columns, so a URL that is
// already saved keeps its id, saved_at, reading state, labels and highlights.
// This file pins the SQL shape PostgREST generates for that request.

let db: PGlite

beforeAll(async () => {
  db = await createMigratedDb()
  await seedFixture(db)
  await db.exec(`
    UPDATE reader.articles
       SET reading_progress = 42, read_at = now(), is_archived = true, is_favorite = true
     WHERE id = '${ID.articleOwner}';
  `)
}, 120_000)

afterAll(async () => {
  await db?.close()
})

const URL = 'https://example.com/a'

const upsert = (title: string) => `
  INSERT INTO reader.articles (
    user_id, url, title, author, description, content_html, content_text,
    word_count, reading_time_mins, site_name, cover_image_url, published_at
  ) VALUES (
    '${OWNER}', '${URL}', '${title}', 'Jane Doe', 'A description', '<p>body</p>', 'body',
    900, 4, 'Example', 'https://example.com/cover.jpg', '2026-12-01T00:00:00Z'
  )
  ON CONFLICT (user_id, url) DO UPDATE SET
    title = EXCLUDED.title,
    author = EXCLUDED.author,
    description = EXCLUDED.description,
    content_html = EXCLUDED.content_html,
    content_text = EXCLUDED.content_text,
    word_count = EXCLUDED.word_count,
    reading_time_mins = EXCLUDED.reading_time_mins,
    site_name = EXCLUDED.site_name,
    cover_image_url = EXCLUDED.cover_image_url,
    published_at = EXCLUDED.published_at
`

describe('saving a URL that is already in the library', () => {
  it('keeps the row, its id and saved_at, and does not reset progress, read state or favourites', async () => {
    const before = (
      await db.query<{ id: string; saved_at: Date }>(
        `SELECT id, saved_at FROM reader.articles WHERE id = '${ID.articleOwner}'`,
      )
    ).rows[0]

    const row = await runAs(db, 'service', async (tx) => {
      await tx.query(upsert('First save'))
      await tx.query(upsert('Second save'))
      return (
        await tx.query<{
          id: string
          title: string
          reading_progress: number
          read_at: Date | null
          is_archived: boolean
          is_favorite: boolean
          saved_at: Date
          count: number
          labels: number
          highlights: number
        }>(`
          SELECT a.id, a.title, a.reading_progress, a.read_at, a.is_archived, a.is_favorite, a.saved_at,
                 (SELECT count(*)::int FROM reader.articles x WHERE x.user_id = '${OWNER}' AND x.url = '${URL}') AS count,
                 (SELECT count(*)::int FROM reader.article_labels l JOIN reader.articles x ON x.id = l.article_id
                   WHERE x.user_id = '${OWNER}' AND x.url = '${URL}') AS labels,
                 (SELECT count(*)::int FROM reader.highlights h JOIN reader.articles x ON x.id = h.article_id
                   WHERE x.user_id = '${OWNER}' AND x.url = '${URL}') AS highlights
            FROM reader.articles a
           WHERE a.id = '${ID.articleOwner}'
        `)
      ).rows[0]
    })

    expect(row.id).toBe(before.id)
    expect(row.saved_at).toEqual(before.saved_at)
    expect(row.title).toBe('Second save')
    expect(row.reading_progress).toBe(42)
    expect(row.read_at).not.toBeNull()
    expect(row.is_archived).toBe(true)
    expect(row.is_favorite).toBe(true)
    expect(row.count).toBe(1)
    expect(row.labels).toBe(1)
    expect(row.highlights).toBe(1)
  })

  it('inserts a new row with the database default for the state columns', async () => {
    const row = await runAs(db, 'service', async (tx) => {
      await tx.query(upsert('Fresh').replace(`'${URL}'`, `'https://example.com/fresh'`))
      return (
        await tx.query<{ reading_progress: number; saved_at: Date }>(
          `SELECT reading_progress, saved_at FROM reader.articles
            WHERE user_id = '${OWNER}' AND url = 'https://example.com/fresh'`,
        )
      ).rows[0]
    })
    expect(row.reading_progress).toBe(0)
    expect(row.saved_at).toBeInstanceOf(Date)
  })
})
