import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { RLS_MATRIX } from './rls-matrix'
import { MIGRATION_FILES, PLATFORM_SCHEMAS, SKIPPED_MIGRATIONS, createMigratedDb } from './supabase-pglite'

// Guard: a table can't ship without RLS, without policies, with a
// policy open to PUBLIC or anon, or without stated expectations in
// rls-matrix.ts. A migration can't dodge the harness either: every file is
// replayed unless SKIPPED_MIGRATIONS says why not.

const APP_TABLES = `
  SELECT n.nspname || '.' || c.relname AS table_name,
         c.relrowsecurity AS rls_enabled,
         (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid)::int AS policy_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p')
    AND n.nspname <> ALL ($1)
    AND n.nspname <> 'information_schema'
    AND n.nspname NOT LIKE 'pg\\_%'
  ORDER BY 1
`

type AppTable = { table_name: string; rls_enabled: boolean; policy_count: number }

let db: PGlite
let tables: AppTable[]

beforeAll(async () => {
  db = await createMigratedDb()
  tables = (await db.query<AppTable>(APP_TABLES, [PLATFORM_SCHEMAS])).rows
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe('RLS guard', () => {
  it('finds the app tables', () => {
    expect(tables.map((t) => t.table_name)).toEqual(
      expect.arrayContaining(['reader.articles', 'plans.plans', 'public.knowledge_chats']),
    )
  })

  it('every app table has RLS enabled', () => {
    expect(tables.filter((t) => !t.rls_enabled).map((t) => t.table_name)).toEqual([])
  })

  it('every app table has at least one policy', () => {
    expect(tables.filter((t) => t.policy_count === 0).map((t) => t.table_name)).toEqual([])
  })

  it('no policy applies to PUBLIC or anon', async () => {
    const { rows } = await db.query<{ policy: string }>(`
      SELECT n.nspname || '.' || c.relname || ': ' || p.polname AS policy
      FROM pg_policy p
      JOIN pg_class c ON c.oid = p.polrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE 0 = ANY (p.polroles)
         OR (SELECT oid FROM pg_roles WHERE rolname = 'anon') = ANY (p.polroles)
      ORDER BY 1
    `)
    expect(rows.map((r) => r.policy)).toEqual([])
  })

  it('every app table has expectations in rls-matrix.ts, and the matrix names no stale tables', () => {
    expect(Object.keys(RLS_MATRIX).sort()).toEqual(tables.map((t) => t.table_name).sort())
  })

  it('every migration is replayed, or skipped for a stated reason', () => {
    expect(Object.keys(SKIPPED_MIGRATIONS).filter((path) => !MIGRATION_FILES.includes(path))).toEqual([])
    expect(MIGRATION_FILES.length - Object.keys(SKIPPED_MIGRATIONS).length).toBeGreaterThanOrEqual(5)
  })
})
