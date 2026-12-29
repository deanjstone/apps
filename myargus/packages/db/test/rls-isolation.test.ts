import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ID, OTHER, OWNER, isAllowed, runAs, seedFixture } from './rls-matrix'
import { createMigratedDb, readMigration } from './supabase-pglite'

// Cross-user cases the per-table matrix can't express: a row the
// caller owns that points at a row someone else owns, ownership handover,
// per-user keys, and the SECURITY DEFINER search RPC.

let db: PGlite

beforeAll(async () => {
  db = await createMigratedDb()
  await seedFixture(db)
  await db.exec(`UPDATE knowledge_chats SET embedding = array_fill(0.1::real, ARRAY[768])::vector`)
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe('references to another user’s rows', () => {
  it('another user cannot tag their own article with the owner’s label', async () => {
    const sql = `INSERT INTO reader.article_labels (article_id, label_id) VALUES ('${ID.articleOther}', '${ID.labelOwner}')`
    expect(await isAllowed(db, 'other', sql)).toBe(false)
  })

  it('the owner cannot tag their article with another user’s label', async () => {
    const sql = `INSERT INTO reader.article_labels (article_id, label_id) VALUES ('${ID.articleOwner2}', '${ID.labelOther}')`
    expect(await isAllowed(db, 'owner', sql)).toBe(false)
  })

  it('another user cannot highlight the owner’s article', async () => {
    const sql = `INSERT INTO reader.highlights (article_id, user_id, text) VALUES ('${ID.articleOwner}', '${OTHER}', 'x')`
    expect(await isAllowed(db, 'other', sql)).toBe(false)
  })

  it('another user cannot attach a chunk to the owner’s chat', async () => {
    const sql = `INSERT INTO knowledge_chunks (id, chat_id, chunk_index, text, user_id) VALUES ('chunk-x', 'chat-owner', 9, 'x', '${OTHER}')`
    expect(await isAllowed(db, 'other', sql)).toBe(false)
  })

  it('another user cannot link the owner’s chat or entity', async () => {
    const toOwnerEntity = `INSERT INTO knowledge_chat_entities (chat_id, entity_id, user_id) VALUES ('chat-other', 'entity-owner', '${OTHER}')`
    const fromOwnerChat = `INSERT INTO knowledge_chat_entities (chat_id, entity_id, user_id) VALUES ('chat-owner', 'entity-other', '${OTHER}')`
    expect(await isAllowed(db, 'other', toOwnerEntity)).toBe(false)
    expect(await isAllowed(db, 'other', fromOwnerChat)).toBe(false)
  })

  it('still lets the owner link their own rows', async () => {
    expect(
      await isAllowed(
        db,
        'owner',
        `INSERT INTO reader.article_labels (article_id, label_id) VALUES ('${ID.articleOwner2}', '${ID.labelOwner}')`,
      ),
    ).toBe(true)
    expect(
      await isAllowed(
        db,
        'owner',
        `INSERT INTO knowledge_chunks (id, chat_id, chunk_index, text, user_id) VALUES ('chunk-y', 'chat-owner', 9, 'x', '${OWNER}')`,
      ),
    ).toBe(true)
  })
})

describe('stockade references to another user’s rows', () => {
  // [table, column, the other user's row, the owner's own row, the owner's row to update]
  const references: [string, string, string, string, string][] = [
    ['stockade.items', 'location_id', ID.locationOther, ID.locationOwner2, ID.itemOwner],
    ['stockade.items', 'category_id', ID.categoryOther, ID.categoryOwner, ID.itemOwner],
    ['stockade.products', 'location_id', ID.locationOther, ID.locationOwner2, ID.productOwner],
    ['stockade.products', 'category_id', ID.categoryOther, ID.categoryOwner, ID.productOwner],
    ['stockade.locations', 'parent_id', ID.locationOther, ID.locationOwner, ID.locationOwner2],
    ['stockade.shopping_list', 'product_id', ID.productOther, ID.productOwner, ID.shoppingOwner],
  ]

  const insertSql = (table: string, column: string, target: string) =>
    table === 'stockade.shopping_list'
      ? `INSERT INTO ${table} (user_id, ${column}) VALUES ('${OWNER}', '${target}')`
      : `INSERT INTO ${table} (user_id, name, ${column}) VALUES ('${OWNER}', 'New', '${target}')`

  it.each(references)('the owner cannot insert a %s row whose %s is another user’s', async (table, column, theirs) => {
    expect(await isAllowed(db, 'owner', insertSql(table, column, theirs))).toBe(false)
  })

  it.each(references)('the owner cannot point a %s row’s %s at another user’s row', async (table, column, theirs, _own, row) => {
    expect(await isAllowed(db, 'owner', `UPDATE ${table} SET ${column} = '${theirs}' WHERE id = '${row}'`)).toBe(false)
  })

  it.each(references)('the owner can still insert a %s row whose %s is their own', async (table, column, _theirs, own) => {
    expect(await isAllowed(db, 'owner', insertSql(table, column, own))).toBe(true)
  })

  it.each(references)('the owner can still point a %s row’s %s at their own row', async (table, column, _theirs, own, row) => {
    expect(await isAllowed(db, 'owner', `UPDATE ${table} SET ${column} = '${own}' WHERE id = '${row}'`)).toBe(true)
  })
})

describe('ownership', () => {
  it.each([
    [`reader.articles`, `id = '${ID.articleOwner}'`],
    [`reader.labels`, `id = '${ID.labelOwner}'`],
    [`reader.highlights`, `id = '${ID.highlightOwner}'`],
    [`knowledge_chats`, `id = 'chat-owner'`],
    [`knowledge_index_state`, `file_path = '/owner.json'`],
  ])('the owner cannot hand a %s row to another user', async (table, where) => {
    expect(await isAllowed(db, 'owner', `UPDATE ${table} SET user_id = '${OTHER}' WHERE ${where}`)).toBe(false)
  })

  it('another user cannot take over the owner’s chat id with an upsert', async () => {
    // Keys are per user, so the upsert lands on a row of their own.
    const sql = `INSERT INTO knowledge_chats (id, title, user_id) VALUES ('chat-owner', 'Hijack', '${OTHER}')
                 ON CONFLICT (user_id, id) DO UPDATE SET title = excluded.title, user_id = excluded.user_id`
    const rows = await runAs(db, 'other', async (tx) => {
      await tx.query(sql)
      await tx.exec('RESET ROLE')
      return (
        await tx.query<{ title: string; user_id: string }>(
          `SELECT title, user_id FROM knowledge_chats WHERE id = 'chat-owner' ORDER BY title`,
        )
      ).rows
    })
    expect(rows).toEqual([
      { title: 'Hijack', user_id: OTHER },
      { title: 'Mine', user_id: OWNER },
    ])
  })

  it('another user cannot reach the owner’s chat id with the global conflict target', async () => {
    const sql = `INSERT INTO knowledge_chats (id, title, user_id) VALUES ('chat-owner', 'Hijack', '${OTHER}')
                 ON CONFLICT (id) DO UPDATE SET title = excluded.title, user_id = excluded.user_id`
    await expect(runAs(db, 'other', (tx) => tx.query(sql))).rejects.toThrow(/no unique or exclusion constraint/)
  })
})

describe('match_knowledge_chats (SECURITY DEFINER)', () => {
  const search = `SELECT id FROM match_knowledge_chats(array_fill(0.1::real, ARRAY[768])::vector, 0.5, 10) ORDER BY id`

  it('returns only the caller’s chats', async () => {
    const owner = await runAs(db, 'owner', async (tx) => (await tx.query<{ id: string }>(search)).rows)
    const other = await runAs(db, 'other', async (tx) => (await tx.query<{ id: string }>(search)).rows)
    expect(owner.map((r) => r.id)).toEqual(['chat-owner', 'chat-owner-2'])
    expect(other.map((r) => r.id)).toEqual(['chat-other'])
  })

  it('returns nothing to anon', async () => {
    const rows = await runAs(db, 'anon', async (tx) => (await tx.query(search)).rows)
    expect(rows).toEqual([])
  })

  it('pins its search_path', async () => {
    const { rows } = await db.query<{ config: string[] | null }>(
      `SELECT proconfig AS config FROM pg_proc WHERE proname = 'match_knowledge_chats'`,
    )
    expect(rows[0].config?.some((setting) => setting.startsWith('search_path='))).toBe(true)
  })
})

describe('20261009000000_rls_isolation_fixes.sql', () => {
  it('applies a second time without error', async () => {
    await expect(db.exec(readMigration('20261009000000_rls_isolation_fixes.sql'))).resolves.toBeDefined()
  })
})
