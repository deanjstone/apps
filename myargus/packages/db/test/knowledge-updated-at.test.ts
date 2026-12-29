import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asRole, createMigratedDb, createSupabaseDb, createUser, readMigration } from './supabase-pglite'

// knowledge sync pulls rows with updated_at past its watermark, so an
// edit pushed by one device must move updated_at for another to see it.

const MIGRATION = readMigration('20261011000000_knowledge_touch_updated_at.sql')

let db: PGlite
let ownerId: string

async function updatedAt(table: string, id: string): Promise<Date> {
  const { rows } = await db.query<{ updated_at: Date }>(`SELECT updated_at FROM ${table} WHERE id = $1`, [id])
  return rows[0].updated_at
}

beforeAll(async () => {
  db = await createMigratedDb()
  ownerId = await createUser(db)
  await db.query(`INSERT INTO knowledge_chats (id, title, user_id) VALUES ('chat-a', 'v1', $1)`, [ownerId])
  await db.query(`INSERT INTO knowledge_clusters (id, label, user_id) VALUES ('cluster-a', 'v1', $1)`, [ownerId])
}, 120_000)

afterAll(async () => {
  await db?.close()
})

describe('knowledge updated_at trigger', () => {
  it('moves knowledge_chats.updated_at forward when the owner re-pushes an edit', async () => {
    const before = await updatedAt('knowledge_chats', 'chat-a')

    const after = await asRole(db, 'authenticated', ownerId, async (tx) => {
      // The sync push: an upsert that does not send updated_at.
      await tx.query(
        `INSERT INTO knowledge_chats (id, title, user_id) VALUES ('chat-a', 'v2', $1)
         ON CONFLICT (user_id, id) DO UPDATE SET title = EXCLUDED.title`,
        [ownerId],
      )
      const { rows } = await tx.query<{ updated_at: Date; title: string }>(
        `SELECT updated_at, title FROM knowledge_chats WHERE id = 'chat-a'`,
      )
      return rows[0]
    })

    expect(after.title).toBe('v2')
    expect(after.updated_at.getTime()).toBeGreaterThan(before.getTime())
  })

  it('ignores a client-supplied updated_at, so a device clock cannot set it', async () => {
    await db.query(`UPDATE knowledge_chats SET title = 'v3', updated_at = '2000-01-01' WHERE id = 'chat-a'`)

    expect((await updatedAt('knowledge_chats', 'chat-a')).getFullYear()).toBeGreaterThan(2000)
  })

  it('moves knowledge_clusters.updated_at forward on update', async () => {
    const before = await updatedAt('knowledge_clusters', 'cluster-a')

    await db.query(`UPDATE knowledge_clusters SET label = 'v2' WHERE id = 'cluster-a'`)

    expect((await updatedAt('knowledge_clusters', 'cluster-a')).getTime()).toBeGreaterThan(before.getTime())
  })

  it('applies a second time without error', async () => {
    await expect(db.exec(MIGRATION)).resolves.toBeDefined()
    const { rows } = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM pg_trigger
       WHERE tgname = 'touch_updated_at' AND tgrelid IN ('public.knowledge_chats'::regclass, 'public.knowledge_clusters'::regclass)`,
    )
    expect(rows[0].count).toBe(2)
  })

  it('is skipped on a project without the knowledge tables', async () => {
    const bare = await createSupabaseDb()
    try {
      await expect(bare.exec(MIGRATION)).resolves.toBeDefined()
    } finally {
      await bare.close()
    }
  })
})
