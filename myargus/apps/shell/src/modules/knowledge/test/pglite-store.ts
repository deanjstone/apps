import { PGlite } from '@electric-sql/pglite'
import { SCHEMA } from '../lib/db-schema'
import { DBStore } from '../lib/db-store'

// The same PGlite engine the db worker runs, in memory instead of OPFS, so
// store tests exercise the real schema and SQL rather than a hand-rolled fake.
// Each new PGlite runs initdb in WASM: ~0.6s on an idle machine, 3-6s on the
// shared CI runner, and 40s+ when that lands beside a vite build. Open
// one per file in beforeAll and resetTestStore between tests instead.
export async function createTestStore(): Promise<{ store: DBStore; pg: PGlite }> {
  const pg = new PGlite()
  await pg.exec(SCHEMA)
  const store = new DBStore({
    query: async <T>(sql: string, params?: unknown[]) => (await pg.query<T>(sql, params)).rows,
    exec: async (sql: string) => { await pg.exec(sql) },
  })
  return { store, pg }
}

// Empties every table the schema created, so a store shared across a file's
// tests starts each one as a fresh createTestStore would.
export async function resetTestStore(pg: PGlite): Promise<void> {
  const { rows } = await pg.query<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`)
  if (rows.length === 0) return
  await pg.exec(`TRUNCATE ${rows.map(row => `"${row.tablename}"`).join(', ')} RESTART IDENTITY`)
}
