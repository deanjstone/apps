import { readFileSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asRole, createMigratedDb, createUser, readMigration } from './supabase-pglite'

// : stockade rows may only reference the same user's rows, and
// stockade.locations.parent_id may not form a cycle. The policies are covered
// in rls-isolation.test.ts; this covers the cycle trigger, the migration's
// refusal to run over existing bad rows, and the read-only pre-check.

const MIGRATION = '20261014000000_stockade_reference_guards.sql'
const MIGRATION_PATH = `supabase/migrations/${MIGRATION}`
const PRECHECK_SQL = readFileSync(
  new URL('../../../supabase/prechecks/20261014000000_stockade_reference_guards.sql', import.meta.url),
  'utf8',
)

type PrecheckRow = { rule: string; violations: number }

let db: PGlite
let owner: string

beforeAll(async () => {
  db = await createMigratedDb()
  owner = await createUser(db)
}, 60_000)

afterAll(async () => {
  await db?.close()
})

// A chain a -> b -> c (a is the root), owned by `userId`.
async function chain(target: PGlite, userId: string): Promise<{ a: string; b: string; c: string }> {
  const [a, b, c] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
  await target.query(
    `INSERT INTO stockade.locations (id, user_id, name, parent_id) VALUES
       ($1, $4, 'a', NULL), ($2, $4, 'b', $1), ($3, $4, 'c', $2)`,
    [a, b, c, userId],
  )
  return { a, b, c }
}

const reparent = (id: string, parentId: string | null) =>
  asRole(db, 'authenticated', owner, (tx) =>
    tx.query('UPDATE stockade.locations SET parent_id = $2 WHERE id = $1', [id, parentId]),
  )

describe('location parent cycles', () => {
  it('rejects a location as its own parent', async () => {
    const { a } = await chain(db, owner)
    await expect(reparent(a, a)).rejects.toThrow(/cycle/)
  })

  it('rejects inserting a location as its own parent', async () => {
    const id = crypto.randomUUID()
    await expect(
      asRole(db, 'authenticated', owner, (tx) =>
        tx.query(`INSERT INTO stockade.locations (id, user_id, name, parent_id) VALUES ($1, $2, 'x', $1)`, [id, owner]),
      ),
    ).rejects.toThrow(/cycle/)
  })

  it('rejects a direct cycle', async () => {
    const { a, b } = await chain(db, owner)
    await expect(reparent(a, b)).rejects.toThrow(/cycle/)
  })

  it('rejects an indirect cycle', async () => {
    const { a, c } = await chain(db, owner)
    await expect(reparent(a, c)).rejects.toThrow(/cycle/)
  })

  it('applies to the service role too', async () => {
    const { a, c } = await chain(db, owner)
    await expect(
      asRole(db, 'service_role', null, (tx) =>
        tx.query('UPDATE stockade.locations SET parent_id = $2 WHERE id = $1', [a, c]),
      ),
    ).rejects.toThrow(/cycle/)
  })

  it('allows a valid re-parent', async () => {
    const { a, b, c } = await chain(db, owner)
    const other = await chain(db, owner)
    await reparent(c, a)
    await reparent(b, other.c)
    await reparent(b, null)
    const { rows } = await db.query<{ id: string; parent_id: string | null }>(
      'SELECT id, parent_id FROM stockade.locations WHERE id = ANY ($1) ORDER BY name',
      [[a, b, c]],
    )
    // reparent rolls back, so the committed tree is unchanged.
    expect(rows).toEqual([
      { id: a, parent_id: null },
      { id: b, parent_id: a },
      { id: c, parent_id: b },
    ])
  })

  it('still clears children when their parent is deleted', async () => {
    const { a, b } = await chain(db, owner)
    await db.query('DELETE FROM stockade.locations WHERE id = $1', [a])
    const { rows } = await db.query('SELECT parent_id FROM stockade.locations WHERE id = $1', [b])
    expect(rows).toEqual([{ parent_id: null }])
  })
})

describe('stockade.set_primary_attachment', () => {
  // Attachments get no entity-ownership check: entity_id is polymorphic and
  // has no foreign key, so there is no cascade or existence probe to block.
  it('still saves a primary photo for an entity id with no row', async () => {
    const entityId = crypto.randomUUID()
    await asRole(db, 'authenticated', owner, async (tx) => {
      await tx.query('SELECT stockade.set_primary_attachment($1, $2, $3)', ['item', entityId, 'x.jpg'])
      const { rows } = await tx.query('SELECT 1 FROM stockade.attachments WHERE entity_id = $1', [entityId])
      expect(rows).toHaveLength(1)
    })
  })
})

describe('pre-check', () => {
  it('reports no violations on clean data', async () => {
    const { rows } = await db.query<PrecheckRow>(PRECHECK_SQL)
    expect(rows.map((row) => row.rule).sort()).toEqual([
      'items.category_id',
      'items.location_id',
      'locations.parent_cycle',
      'locations.parent_depth',
      'locations.parent_id',
      'products.category_id',
      'products.location_id',
      'shopping_list.product_id',
    ])
    expect(rows.every((row) => row.violations === 0)).toBe(true)
  })
})

describe(MIGRATION, () => {
  it('is safe to apply again', async () => {
    const snapshot = () =>
      db.query(
        `SELECT polname, pg_get_expr(polqual, polrelid) AS using, pg_get_expr(polwithcheck, polrelid) AS check
         FROM pg_policy WHERE polrelid::regclass::text LIKE 'stockade.%' ORDER BY polrelid::regclass::text, polname`,
      )
    const before = await snapshot()
    await db.exec(readMigration(MIGRATION))
    expect((await snapshot()).rows).toEqual(before.rows)
  })

  it('refuses to run over existing violations, changes nothing, and runs once they are fixed', async () => {
    const legacy = await createMigratedDb({ before: MIGRATION_PATH })
    try {
      const mine = await createUser(legacy)
      const theirs = await createUser(legacy)
      const { a, c } = await chain(legacy, mine)
      await legacy.query('UPDATE stockade.locations SET parent_id = $2 WHERE id = $1', [a, c])
      const foreign = crypto.randomUUID()
      await legacy.query(`INSERT INTO stockade.categories (id, user_id, name) VALUES ($1, $2, 'theirs')`, [foreign, theirs])
      await legacy.query(`INSERT INTO stockade.items (user_id, name, category_id) VALUES ($1, 'mine', $2)`, [mine, foreign])

      const { rows } = await legacy.query<PrecheckRow>(PRECHECK_SQL)
      const violations = Object.fromEntries(rows.map((row) => [row.rule, row.violations]))
      expect(violations['locations.parent_cycle']).toBe(3)
      expect(violations['items.category_id']).toBe(1)

      await expect(legacy.exec(readMigration(MIGRATION))).rejects.toThrow(/items.category_id: 1, locations.parent_cycle: 3/)
      const trigger = await legacy.query(`SELECT 1 FROM pg_trigger WHERE tgname = 'locations_no_parent_cycle'`)
      expect(trigger.rows).toHaveLength(0)

      await legacy.query('UPDATE stockade.locations SET parent_id = NULL WHERE id = $1', [a])
      await legacy.query('UPDATE stockade.items SET category_id = NULL WHERE user_id = $1', [mine])
      await legacy.exec(readMigration(MIGRATION))
      const created = await legacy.query(`SELECT 1 FROM pg_trigger WHERE tgname = 'locations_no_parent_cycle'`)
      expect(created.rows).toHaveLength(1)
    } finally {
      await legacy.close()
    }
  }, 60_000)
})
