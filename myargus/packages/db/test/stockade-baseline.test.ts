import { readFileSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import liveCatalog from './fixtures/stockade-live-catalog.json'
import { createMigratedDb, readMigration } from './supabase-pglite'

// The stockade baseline must recreate the live schema exactly, and be
// a no-op where that schema already exists. fixtures/stockade-live-catalog.json
// is stockade-catalog.sql run against the live project
// (scripts/stockade-live-catalog.sh); here the same query runs against the
// migrations replayed in PGlite, up to the first one that changes stockade
// on purpose.

const BASELINE = '20260701000000_stockade_baseline.sql'
const FIRST_CHANGE = 'supabase/migrations/20261012000000_stockade_rls_authenticated.sql'
const CATALOG_SQL = readFileSync(new URL('./stockade-catalog.sql', import.meta.url), 'utf8')

type CatalogRow = { kind: string; name: string; def: string }

async function catalog(db: PGlite): Promise<CatalogRow[]> {
  return (await db.query<CatalogRow>(CATALOG_SQL)).rows
}

let db: PGlite

beforeAll(async () => {
  db = await createMigratedDb({ before: FIRST_CHANGE })
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe('stockade baseline', () => {
  it('replays to the live catalog, object for object', async () => {
    expect(await catalog(db)).toEqual(liveCatalog)
  })

  it('captures every live object kind', () => {
    const kinds = new Set(liveCatalog.map((row) => row.kind))
    expect([...kinds].sort()).toEqual(
      ['bucket', 'column', 'constraint', 'default_acl', 'enum', 'function', 'index', 'policy', 'publication', 'schema', 'table', 'trigger'],
    )
  })

  it('changes nothing when applied again', async () => {
    const before = await catalog(db)
    await db.exec(readMigration(BASELINE))
    expect(await catalog(db)).toEqual(before)
  })

  it('adds a constraint an existing table lacks', async () => {
    await db.exec('ALTER TABLE stockade.items DROP CONSTRAINT items_location_id_fkey')
    await db.exec(readMigration(BASELINE))
    expect(await catalog(db)).toEqual(liveCatalog)
  })

  it('leaves a later policy in place when applied after it', async () => {
    const hardened = await createMigratedDb()
    try {
      const before = await catalog(hardened)
      await hardened.exec(readMigration(BASELINE))
      expect(await catalog(hardened)).toEqual(before)
    } finally {
      await hardened.close()
    }
  }, 60_000)
})
