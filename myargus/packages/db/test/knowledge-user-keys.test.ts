import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { OTHER, OWNER, runAs, seedFixture } from './rls-matrix'
import { createMigratedDb, createSupabaseDb, readMigration } from './supabase-pglite'

// Knowledge ids are deterministic (`claude:2026-10-01:hello`), so two users
// can hold the same one. With a global key, a row another user already had
// failed the owner's upsert with an RLS error, and with it the whole sync
// push. The keys are now per user.

const FILE = '20261011010000_knowledge_user_keys.sql'
const MIGRATION = readMigration(FILE)

const TABLES = [
  'knowledge_chats',
  'knowledge_chunks',
  'knowledge_entities',
  'knowledge_chat_entities',
  'knowledge_graph_edges',
  'knowledge_clusters',
  'knowledge_index_state',
]

// The other user's rows under the ids the owner pushes below.
async function seedOtherUsersRows(db: PGlite): Promise<void> {
  await db.exec(`
    INSERT INTO knowledge_chats (id, title, user_id) VALUES ('shared', 'Theirs', '${OTHER}');
    INSERT INTO knowledge_chunks (id, chat_id, chunk_index, text, user_id) VALUES ('shared', 'shared', 0, 'theirs', '${OTHER}');
    INSERT INTO knowledge_entities (id, label, user_id) VALUES ('shared', 'Theirs', '${OTHER}');
    INSERT INTO knowledge_chat_entities (chat_id, entity_id, user_id) VALUES ('shared', 'shared', '${OTHER}');
    INSERT INTO knowledge_graph_edges (from_id, to_id, edge_type, weight, user_id) VALUES ('shared', 'shared', 'similar', 0.1, '${OTHER}');
    INSERT INTO knowledge_clusters (id, label, chat_ids, user_id) VALUES ('shared', 'Theirs', '{shared}', '${OTHER}');
    INSERT INTO knowledge_index_state (file_path, file_hash, user_id) VALUES ('shared', 'theirs', '${OTHER}');
  `)
}

// What each table holds, in a stable order, for before/after comparisons.
async function snapshot(db: PGlite): Promise<Record<string, unknown[]>> {
  const tables: Record<string, unknown[]> = {}
  for (const table of TABLES) {
    const { rows } = await db.query(`SELECT to_jsonb(t) - 'embedding' AS row FROM public.${table} t`)
    tables[table] = rows.map((r) => (r as { row: unknown }).row).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  }
  return tables
}

async function primaryKey(db: PGlite, table: string): Promise<string> {
  const { rows } = await db.query<{ definition: string }>(
    `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid = $1::regclass AND contype = 'p'`,
    [`public.${table}`],
  )
  return rows[0].definition
}

describe('a second user holding the same id', () => {
  let db: PGlite

  beforeAll(async () => {
    db = await createMigratedDb()
    await seedFixture(db)
    await seedOtherUsersRows(db)
  }, 120_000)

  afterAll(async () => {
    await db?.close()
  })

  // The statements PostgREST builds for the knowledge app's sync push.
  it.each([
    [
      'knowledge_chats',
      `INSERT INTO knowledge_chats (id, title, user_id) VALUES ('shared', 'Mine', '${OWNER}')
       ON CONFLICT (user_id, id) DO UPDATE SET title = EXCLUDED.title, user_id = EXCLUDED.user_id`,
      `id = 'shared'`,
    ],
    [
      'knowledge_graph_edges',
      `INSERT INTO knowledge_graph_edges (from_id, to_id, edge_type, weight, user_id) VALUES ('shared', 'shared', 'similar', 0.9, '${OWNER}')
       ON CONFLICT (user_id, from_id, to_id, edge_type) DO UPDATE SET weight = EXCLUDED.weight, user_id = EXCLUDED.user_id`,
      `from_id = 'shared'`,
    ],
    [
      'knowledge_clusters',
      `INSERT INTO knowledge_clusters (id, label, chat_ids, user_id) VALUES ('shared', 'Mine', '{shared}', '${OWNER}')
       ON CONFLICT (user_id, id) DO UPDATE SET label = EXCLUDED.label, user_id = EXCLUDED.user_id`,
      `id = 'shared'`,
    ],
  ])('does not block the owner’s %s sync push', async (table, push, where) => {
    const rows = await runAs(db, 'owner', async (tx) => {
      await tx.query(push)
      await tx.query(push)
      return (await tx.query<{ user_id: string }>(`SELECT user_id FROM ${table} WHERE ${where}`)).rows
    })
    expect(rows).toEqual([{ user_id: OWNER }])
  })

  it('lets the owner store their own entity, chunk, link and index state under the same ids', async () => {
    const counts = await runAs(db, 'owner', async (tx) => {
      await tx.exec(`
        INSERT INTO knowledge_chats (id, title, user_id) VALUES ('shared', 'Mine', '${OWNER}');
        INSERT INTO knowledge_entities (id, label, user_id) VALUES ('shared', 'Mine', '${OWNER}');
        INSERT INTO knowledge_chunks (id, chat_id, chunk_index, text, user_id) VALUES ('shared', 'shared', 0, 'mine', '${OWNER}');
        INSERT INTO knowledge_chat_entities (chat_id, entity_id, user_id) VALUES ('shared', 'shared', '${OWNER}');
        INSERT INTO knowledge_index_state (file_path, file_hash, user_id) VALUES ('shared', 'mine', '${OWNER}')
          ON CONFLICT (user_id, file_path) DO UPDATE SET file_hash = EXCLUDED.file_hash;
      `)
      const { rows } = await tx.query<{ count: number }>(
        `SELECT (SELECT count(*) FROM knowledge_chunks WHERE id = 'shared')
              + (SELECT count(*) FROM knowledge_chat_entities WHERE chat_id = 'shared')
              + (SELECT count(*) FROM knowledge_index_state WHERE file_path = 'shared') AS count`,
      )
      return rows[0].count
    })
    expect(Number(counts)).toBe(3)
  })

  it('leaves the other user’s rows untouched', async () => {
    await runAs(db, 'owner', async (tx) => {
      await tx.query(
        `INSERT INTO knowledge_chats (id, title, user_id) VALUES ('shared', 'Mine', '${OWNER}')
         ON CONFLICT (user_id, id) DO UPDATE SET title = EXCLUDED.title`,
      )
      await tx.exec('RESET ROLE')
      const { rows } = await tx.query<{ title: string; user_id: string }>(
        `SELECT title, user_id FROM knowledge_chats WHERE id = 'shared' ORDER BY title`,
      )
      expect(rows).toEqual([
        { title: 'Mine', user_id: OWNER },
        { title: 'Theirs', user_id: OTHER },
      ])
    })
  })

  it('cascades a chat delete to the owner’s chunks and links only', async () => {
    const remaining = await runAs(db, 'service', async (tx) => {
      await tx.exec(`
        INSERT INTO knowledge_chats (id, title, user_id) VALUES ('shared', 'Mine', '${OWNER}');
        INSERT INTO knowledge_entities (id, label, user_id) VALUES ('shared', 'Mine', '${OWNER}');
        INSERT INTO knowledge_chunks (id, chat_id, chunk_index, text, user_id) VALUES ('shared', 'shared', 0, 'mine', '${OWNER}');
        INSERT INTO knowledge_chat_entities (chat_id, entity_id, user_id) VALUES ('shared', 'shared', '${OWNER}');
        DELETE FROM knowledge_chats WHERE id = 'shared' AND user_id = '${OWNER}';
      `)
      const { rows } = await tx.query<{ table: string; user_id: string }>(
        `SELECT 'chunk' AS table, user_id FROM knowledge_chunks WHERE id = 'shared'
         UNION ALL SELECT 'link', user_id FROM knowledge_chat_entities WHERE chat_id = 'shared'`,
      )
      return rows
    })
    expect(remaining).toEqual([
      { table: 'chunk', user_id: OTHER },
      { table: 'link', user_id: OTHER },
    ])
  })

  it('rejects a chunk that points at a chat its user does not own', async () => {
    await expect(
      runAs(db, 'service', (tx) =>
        tx.query(`INSERT INTO knowledge_chunks (id, chat_id, chunk_index, text, user_id) VALUES ('stray', 'chat-other', 0, 'x', '${OWNER}')`),
      ),
    ).rejects.toThrow(/foreign key/)
  })
})

describe(FILE, () => {
  it('keys every knowledge table on user_id first', async () => {
    const db = await createMigratedDb()
    try {
      expect(await Promise.all(TABLES.map((table) => primaryKey(db, table)))).toEqual([
        'PRIMARY KEY (user_id, id)',
        'PRIMARY KEY (user_id, id)',
        'PRIMARY KEY (user_id, id)',
        'PRIMARY KEY (user_id, chat_id, entity_id)',
        'PRIMARY KEY (user_id, from_id, to_id, edge_type)',
        'PRIMARY KEY (user_id, id)',
        'PRIMARY KEY (user_id, file_path)',
      ])
    } finally {
      await db.close()
    }
  }, 120_000)

  it('keeps every existing row, and applies a second time without error', async () => {
    const db = await createMigratedDb({ before: `supabase/migrations/${FILE}` })
    try {
      await seedFixture(db)
      const before = await snapshot(db)

      await db.exec(MIGRATION)
      expect(await snapshot(db)).toEqual(before)
      expect(await primaryKey(db, 'knowledge_chats')).toBe('PRIMARY KEY (user_id, id)')

      await db.exec(MIGRATION)
      expect(await snapshot(db)).toEqual(before)
    } finally {
      await db.close()
    }
  }, 120_000)

  it.each([
    ['a row with no user_id', `INSERT INTO knowledge_chats (id, title) VALUES ('orphan', 'No owner')`, /knowledge_chats has 1 row\(s\) with no user_id/],
    [
      'a chunk owned by someone other than its chat’s owner',
      `INSERT INTO knowledge_chunks (id, chat_id, chunk_index, text, user_id) VALUES ('crossed', 'chat-owner', 0, 'x', '${OTHER}')`,
      /knowledge_chunks has 1 row\(s\) pointing at another user's chat/,
    ],
    [
      'a link owned by someone other than its entity’s owner',
      `INSERT INTO knowledge_chat_entities (chat_id, entity_id, user_id) VALUES ('chat-owner', 'entity-other', '${OWNER}')`,
      /knowledge_chat_entities has 1 row\(s\) pointing at another user's chat or entity/,
    ],
  ])('refuses, changing nothing, when the data holds %s', async (_case, insert, message) => {
    const db = await createMigratedDb({ before: `supabase/migrations/${FILE}` })
    try {
      await seedFixture(db)
      await db.exec(insert)
      const before = await snapshot(db)

      await expect(db.exec(MIGRATION)).rejects.toThrow(message)
      expect(await snapshot(db)).toEqual(before)
      expect(await primaryKey(db, 'knowledge_chats')).toBe('PRIMARY KEY (id)')
    } finally {
      await db.close()
    }
  }, 120_000)

  // apps/shell/src/modules/knowledge/lib/sync.ts retries on the global key on exactly this code.
  it('fails the per-user conflict target with 42P10 until it is applied', async () => {
    const db = await createMigratedDb({ before: `supabase/migrations/${FILE}` })
    try {
      await seedFixture(db)
      await expect(
        runAs(db, 'owner', (tx) =>
          tx.query(
            `INSERT INTO knowledge_chats (id, title, user_id) VALUES ('chat-owner', 'Mine', '${OWNER}')
             ON CONFLICT (user_id, id) DO UPDATE SET title = EXCLUDED.title`,
          ),
        ),
      ).rejects.toMatchObject({ code: '42P10' })
    } finally {
      await db.close()
    }
  }, 120_000)

  it('is skipped on a project without the knowledge tables', async () => {
    const bare = await createSupabaseDb()
    try {
      await expect(bare.exec(MIGRATION)).resolves.toBeDefined()
    } finally {
      await bare.close()
    }
  })
})
