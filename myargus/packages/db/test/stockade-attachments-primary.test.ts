import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asRole, createMigratedDb, createUser, readMigration } from './supabase-pglite'

// : the client's attachments upsert named (entity_type, entity_id, is_primary),
// which no index backs, so Postgres rejected every photo save with 42P10.
// One primary photo per entity is a partial unique index, which an
// `onConflict` column list cannot target; stockade.set_primary_attachment
// is the write path instead.

const MIGRATION = '20261013000000_stockade_attachments_primary_index.sql'
const MIGRATION_PATH = `supabase/migrations/${MIGRATION}`

const SET_PRIMARY = 'SELECT stockade.set_primary_attachment($1, $2, $3)'

let db: PGlite
let owner: string
let stranger: string

beforeAll(async () => {
  db = await createMigratedDb()
  owner = await createUser(db)
  stranger = await createUser(db)
}, 60_000)

afterAll(async () => {
  await db?.close()
})

async function primaryRows(entityId: string) {
  const { rows } = await db.query<{ storage_path: string; user_id: string }>(
    `SELECT storage_path, user_id FROM stockade.attachments
     WHERE entity_id = $1 AND is_primary ORDER BY created_at`,
    [entityId],
  )
  return rows
}

describe('attachments_one_primary', () => {
  it('is a partial unique index on (entity_type, entity_id) where is_primary', async () => {
    const { rows } = await db.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE schemaname = 'stockade' AND indexname = 'attachments_one_primary'`,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].indexdef).toContain('CREATE UNIQUE INDEX')
    expect(rows[0].indexdef).toContain('(entity_type, entity_id)')
    expect(rows[0].indexdef).toContain('WHERE is_primary')
  })

  it('rejects a second primary row for the same entity', async () => {
    const entityId = crypto.randomUUID()
    const insert = `INSERT INTO stockade.attachments (user_id, entity_type, entity_id, storage_path, is_primary)
                    VALUES ($1, 'item', $2, $3, true)`
    await db.query(insert, [owner, entityId, 'a.jpg'])
    await expect(db.query(insert, [owner, entityId, 'b.jpg'])).rejects.toMatchObject({ code: '23505' })
  })

  it('allows any number of non-primary rows, alongside one primary', async () => {
    const entityId = crypto.randomUUID()
    const insert = `INSERT INTO stockade.attachments (user_id, entity_type, entity_id, storage_path, is_primary)
                    VALUES ($1, 'product', $2, $3, $4)`
    for (const path of ['1.jpg', '2.jpg', '3.jpg', '4.jpg']) {
      await db.query(insert, [owner, entityId, path, false])
    }
    await db.query(insert, [owner, entityId, 'primary.jpg', true])
    const { rows } = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM stockade.attachments WHERE entity_id = $1',
      [entityId],
    )
    expect(rows[0].count).toBe(5)
  })

  it('keeps items and products with the same id apart', async () => {
    const entityId = crypto.randomUUID()
    await asRole(db, 'authenticated', owner, async (tx) => {
      await tx.query(SET_PRIMARY, ['item', entityId, 'item.jpg'])
      await tx.query(SET_PRIMARY, ['product', entityId, 'product.jpg'])
      const { rows } = await tx.query('SELECT 1 FROM stockade.attachments WHERE entity_id = $1', [entityId])
      expect(rows).toHaveLength(2)
    })
  })
})

describe('why the client cannot upsert', () => {
  // The statements PostgREST builds for `.upsert(row, { onConflict })`: a column
  // list and no index predicate, which Postgres needs to pick a partial index.
  const upsertOn = (columns: string) =>
    `INSERT INTO stockade.attachments (user_id, entity_type, entity_id, storage_path, is_primary)
     VALUES ($1, 'item', $2, 'x.jpg', true)
     ON CONFLICT (${columns}) DO UPDATE SET storage_path = EXCLUDED.storage_path`

  it('hits 42P10 for the old onConflict columns', async () => {
    await expect(db.query(upsertOn('entity_type, entity_id, is_primary'), [owner, crypto.randomUUID()]))
      .rejects.toMatchObject({ code: '42P10' })
  })

  it('hits 42P10 for the index columns too, so the predicate cannot be left out', async () => {
    await expect(db.query(upsertOn('entity_type, entity_id'), [owner, crypto.randomUUID()]))
      .rejects.toMatchObject({ code: '42P10' })
  })
})

describe('stockade.set_primary_attachment', () => {
  it('saves the first primary photo as the caller', async () => {
    const entityId = crypto.randomUUID()
    await asRole(db, 'authenticated', owner, async (tx) => {
      await tx.query(SET_PRIMARY, ['item', entityId, `${owner}/items/${entityId}/1.jpg`])
      const { rows } = await tx.query<{ storage_path: string; user_id: string; is_primary: boolean }>(
        'SELECT storage_path, user_id, is_primary FROM stockade.attachments WHERE entity_id = $1',
        [entityId],
      )
      expect(rows).toEqual([{ storage_path: `${owner}/items/${entityId}/1.jpg`, user_id: owner, is_primary: true }])
    })
  })

  it('updates the primary row on a second save instead of adding one', async () => {
    const entityId = crypto.randomUUID()
    await asRole(db, 'authenticated', owner, async (tx) => {
      await tx.query(SET_PRIMARY, ['product', entityId, 'first.jpg'])
      await tx.query(SET_PRIMARY, ['product', entityId, 'second.jpg'])
      const { rows } = await tx.query<{ storage_path: string }>(
        'SELECT storage_path FROM stockade.attachments WHERE entity_id = $1',
        [entityId],
      )
      expect(rows).toEqual([{ storage_path: 'second.jpg' }])
    })
  })

  it('leaves non-primary photos alone', async () => {
    const entityId = crypto.randomUUID()
    await asRole(db, 'authenticated', owner, async (tx) => {
      await tx.query(
        `INSERT INTO stockade.attachments (user_id, entity_type, entity_id, storage_path)
         VALUES ($1, 'item', $2, 'extra.jpg')`,
        [owner, entityId],
      )
      await tx.query(SET_PRIMARY, ['item', entityId, 'main.jpg'])
      await tx.query(SET_PRIMARY, ['item', entityId, 'main2.jpg'])
      const { rows } = await tx.query<{ storage_path: string; is_primary: boolean }>(
        'SELECT storage_path, is_primary FROM stockade.attachments WHERE entity_id = $1 ORDER BY storage_path',
        [entityId],
      )
      expect(rows).toEqual([
        { storage_path: 'extra.jpg', is_primary: false },
        { storage_path: 'main2.jpg', is_primary: true },
      ])
    })
  })

  it("cannot take over another user's primary photo", async () => {
    const entityId = crypto.randomUUID()
    await db.query(
      `INSERT INTO stockade.attachments (user_id, entity_type, entity_id, storage_path, is_primary)
       VALUES ($1, 'item', $2, 'owners.jpg', true)`,
      [owner, entityId],
    )
    await asRole(db, 'authenticated', stranger, async (tx) => {
      await expect(tx.query(SET_PRIMARY, ['item', entityId, 'stolen.jpg'])).rejects.toThrow()
    })
    expect(await primaryRows(entityId)).toEqual([{ storage_path: 'owners.jpg', user_id: owner }])
  })

  it('is not callable by anon', async () => {
    await asRole(db, 'anon', null, async (tx) => {
      await expect(tx.query(SET_PRIMARY, ['item', crypto.randomUUID(), 'x.jpg'])).rejects.toMatchObject({
        message: expect.stringContaining('permission denied'),
      })
    })
  })
})

describe(MIGRATION, () => {
  it('is safe to apply again', async () => {
    const before = await db.query('SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1 ORDER BY 1', ['stockade'])
    await db.exec(readMigration(MIGRATION))
    const after = await db.query('SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1 ORDER BY 1', ['stockade'])
    expect(after.rows).toEqual(before.rows)
  })

  it('refuses to run over duplicate primary rows, and creates nothing', async () => {
    const legacy = await createMigratedDb({ before: MIGRATION_PATH })
    try {
      const userId = await createUser(legacy)
      const entityId = crypto.randomUUID()
      for (const path of ['a.jpg', 'b.jpg']) {
        await legacy.query(
          `INSERT INTO stockade.attachments (user_id, entity_type, entity_id, storage_path, is_primary)
           VALUES ($1, 'item', $2, $3, true)`,
          [userId, entityId, path],
        )
      }
      await expect(legacy.exec(readMigration(MIGRATION))).rejects.toThrow(/more than one primary attachment/)
      const { rows } = await legacy.query(`SELECT 1 FROM pg_indexes WHERE indexname = 'attachments_one_primary'`)
      expect(rows).toHaveLength(0)

      await legacy.query('DELETE FROM stockade.attachments WHERE storage_path = $1', ['b.jpg'])
      await legacy.exec(readMigration(MIGRATION))
      const created = await legacy.query(`SELECT 1 FROM pg_indexes WHERE indexname = 'attachments_one_primary'`)
      expect(created.rows).toHaveLength(1)
    } finally {
      await legacy.close()
    }
  }, 60_000)

  it('applies cleanly to a table with no attachments', async () => {
    const empty = await createMigratedDb({ before: MIGRATION_PATH })
    try {
      await empty.exec(readMigration(MIGRATION))
    } finally {
      await empty.close()
    }
  }, 60_000)
})
