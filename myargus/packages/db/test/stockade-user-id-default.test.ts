import { readFileSync } from 'node:fs'
import type { PGlite, Transaction } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asRole, createMigratedDb, createUser, readMigration } from './supabase-pglite'

// : every stockade user_id is NOT NULL with no default, and "owner only"
// checks it against auth.uid(), so an insert that leaves it out fails RLS.
// The migration defaults it to auth.uid(); WITH CHECK still rejects a row
// that names another user.

const MIGRATION = '20261015000000_stockade_user_id_default.sql'
const PRECHECK_SQL = readFileSync(
  new URL('../../../supabase/prechecks/20261015000000_stockade_user_id_default.sql', import.meta.url),
  'utf8',
)

const TABLES = ['attachments', 'categories', 'items', 'locations', 'products', 'shopping_list']

type PrecheckRow = { table_name: string; column_default: string | null }

let db: PGlite
let owner: string
let other: string
let productId: string

beforeAll(async () => {
  db = await createMigratedDb()
  owner = await createUser(db)
  other = await createUser(db)
  productId = crypto.randomUUID()
  await db.query(`INSERT INTO stockade.products (id, user_id, name) VALUES ($1, $2, 'Milk')`, [productId, owner])
}, 60_000)

afterAll(async () => {
  await db?.close()
})

// One insert per table, naming user_id only when `userId` is given.
function insert(tx: Transaction, table: string, userId?: string) {
  const values: Record<string, unknown> =
    table === 'attachments'
      ? { entity_type: 'item', entity_id: crypto.randomUUID(), storage_path: 'x/y.jpg' }
      : table === 'shopping_list'
        ? { product_id: productId, quantity_needed: 1 }
        : { name: 'Row' }
  if (userId) values.user_id = userId
  const columns = Object.keys(values)
  const placeholders = columns.map((_, index) => `$${index + 1}`)
  return tx.query<{ user_id: string }>(
    `INSERT INTO stockade.${table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING user_id`,
    Object.values(values),
  )
}

describe('stockade user_id default', () => {
  it.each(TABLES)('fills %s.user_id from auth.uid() when the insert leaves it out', async (table) => {
    const result = await asRole(db, 'authenticated', owner, (tx) => insert(tx, table))
    expect(result.rows[0].user_id).toBe(owner)
  })

  it.each(TABLES)('still rejects a %s row naming another user', async (table) => {
    await expect(asRole(db, 'authenticated', owner, (tx) => insert(tx, table, other))).rejects.toThrow(
      /row-level security/,
    )
  })

  it('still rejects an insert with no signed-in user', async () => {
    await expect(asRole(db, 'authenticated', null, (tx) => insert(tx, 'items'))).rejects.toThrow()
  })

  it('changes nothing when applied again', async () => {
    const before = (await db.query<PrecheckRow>(PRECHECK_SQL)).rows
    await db.exec(readMigration(MIGRATION))
    expect((await db.query<PrecheckRow>(PRECHECK_SQL)).rows).toEqual(before)
  })
})

describe('pre-check', () => {
  it('lists every stockade user_id column with its default', async () => {
    const { rows } = await db.query<PrecheckRow>(PRECHECK_SQL)
    expect(rows).toEqual(TABLES.map((table_name) => ({ table_name, column_default: 'auth.uid()' })))
  })

  it('reports no default before the migration', async () => {
    const before = await createMigratedDb({ before: `supabase/migrations/${MIGRATION}` })
    try {
      const { rows } = await before.query<PrecheckRow>(PRECHECK_SQL)
      expect(rows).toEqual(TABLES.map((table_name) => ({ table_name, column_default: null })))
    } finally {
      await before.close()
    }
  })
})
