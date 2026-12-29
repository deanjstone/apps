import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ID, OWNER, OTHER, runAs, seedFixture, seedQuickLinks } from './rls-matrix'
import { createMigratedDb } from './supabase-pglite'

// Quick links: one row per user and href, non-blank label and href,
// owner-only access through RLS, and rows cascade when the user is deleted.

let db: PGlite

beforeAll(async () => {
  db = await createMigratedDb()
  await seedFixture(db)
  await seedQuickLinks(db)
}, 120_000)

afterAll(async () => {
  await db?.close()
})

describe('shell.quick_links', () => {
  it('stores one row per user and href', async () => {
    await expect(
      db.query(`INSERT INTO shell.quick_links (user_id, label, href) VALUES ($1, 'Copy', 'https://example.com/owner')`, [OWNER]),
    ).rejects.toThrow(/quick_links_user_id_href_key|duplicate key/)
  })

  it('allows two users to save the same href', async () => {
    await expect(
      db.query(`INSERT INTO shell.quick_links (user_id, label, href) VALUES ($1, 'Docs', 'https://example.com/owner')`, [OTHER]),
    ).resolves.toBeDefined()
  })

  it('refuses a blank label or blank href', async () => {
    await expect(
      db.query(`INSERT INTO shell.quick_links (user_id, label, href) VALUES ($1, '  ', 'https://example.com/blank-label')`, [OWNER]),
    ).rejects.toThrow(/check constraint/)
    await expect(
      db.query(`INSERT INTO shell.quick_links (user_id, label, href) VALUES ($1, 'Blank href', '   ')`, [OWNER]),
    ).rejects.toThrow(/check constraint/)
  })

  it('lets the owner list only their own links, oldest first', async () => {
    const rows = await runAs(db, 'owner', async (tx) =>
      (await tx.query<{ id: string; label: string }>(
        `SELECT id, label FROM shell.quick_links ORDER BY created_at, id`,
      )).rows,
    )
    expect(rows.some((row) => row.id === ID.quickLinkOwner)).toBe(true)
    expect(rows.some((row) => row.id === ID.quickLinkOther)).toBe(false)
  })

  it('lets the service role read every row', async () => {
    const rows = await runAs(db, 'service', async (tx) =>
      (await tx.query<{ id: string }>(`SELECT id FROM shell.quick_links`)).rows,
    )
    expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining([ID.quickLinkOwner, ID.quickLinkOther]))
  })

  it('cascades when the user is deleted', async () => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO auth.users (id) VALUES (gen_random_uuid()) RETURNING id`,
    )
    const userId = rows[0].id
    await db.query(
      `INSERT INTO shell.quick_links (user_id, label, href) VALUES ($1, 'Temp', 'https://example.com/temp')`,
      [userId],
    )
    await db.query(`DELETE FROM auth.users WHERE id = $1`, [userId])
    const left = await db.query(`SELECT 1 FROM shell.quick_links WHERE user_id = $1`, [userId])
    expect(left.rows).toEqual([])
  })
})
