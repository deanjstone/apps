import { readdirSync, readFileSync } from 'node:fs'
import { PGlite, type Transaction } from '@electric-sql/pglite'
import { vector } from '@electric-sql/pglite-pgvector'

// The parts of a Supabase database a migration leans on — the API roles, the
// auth schema and auth.uid() — stubbed onto an in-memory PGlite, so migrations
// under supabase/migrations/ run as real SQL without a Supabase instance.
const SUPABASE_STUB = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;

  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id UUID PRIMARY KEY);
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

  CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
`

export type ApiRole = 'anon' | 'authenticated' | 'service_role'

// What the rest of the migrations touch outside their own schemas: the
// extensions schema, the storage bucket and object tables, and Supabase's
// default grants.
// The grants go to anon too, so RLS is the only barrier under test; a
// migration that revokes them (plans) still does so.
const SUPABASE_PLATFORM_STUB = `
  CREATE SCHEMA extensions;
  CREATE SCHEMA storage;
  CREATE TABLE storage.buckets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    public BOOLEAN,
    file_size_limit BIGINT,
    allowed_mime_types TEXT[]
  );
  CREATE TABLE storage.objects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket_id TEXT REFERENCES storage.buckets (id),
    name TEXT,
    owner UUID
  );
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  -- As live: every path segment but the file name.
  CREATE FUNCTION storage.foldername(name TEXT) RETURNS TEXT[] LANGUAGE plpgsql IMMUTABLE AS $$
  DECLARE
    _parts TEXT[];
  BEGIN
    SELECT string_to_array(name, '/') INTO _parts;
    RETURN _parts[1 : array_length(_parts, 1) - 1];
  END
  $$;
  GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
  GRANT ALL ON storage.objects TO anon, authenticated, service_role;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
`

// Schemas Supabase owns rather than the app. RLS checks skip them.
export const PLATFORM_SCHEMAS = ['auth', 'storage', 'extensions']

const SUPABASE_MIGRATIONS_DIR = new URL('../../../supabase/migrations/', import.meta.url)
const PACKAGE_MIGRATIONS_DIR = new URL('../migrations/', import.meta.url)

// Every migration file, in apply order: knowledge's flat files under
// packages/db/migrations first (they predate the timestamped ones), then
// supabase/migrations by timestamp.
export const MIGRATION_FILES: string[] = [
  ...readdirSync(PACKAGE_MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => `packages/db/migrations/${name}`),
  ...readdirSync(SUPABASE_MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => `supabase/migrations/${name}`),
]

// Migrations createMigratedDb cannot replay, and why. None of them creates a table.
export const SKIPPED_MIGRATIONS: Record<string, string> = {
  'supabase/migrations/20260702000000_schedule_low_stock_alert.sql':
    'pg_cron and pg_net are not available in PGlite; the migration only schedules a job.',
}

export function readMigration(fileName: string): string {
  return readFileSync(new URL(fileName, SUPABASE_MIGRATIONS_DIR), 'utf8')
}

function readMigrationFile(path: string): string {
  return readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')
}

export async function createSupabaseDb(): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(SUPABASE_STUB)
  return db
}

// A database with every replayable migration applied, as the live project
// would have them. Schemas no migration grants (reader) get Supabase-style
// API grants, the worst case for a schema exposed in the dashboard.
// With `before`, stops short of that migration file, for testing a migration
// against rows written under the schema it replaces.
export async function createMigratedDb(options: { before?: string } = {}): Promise<PGlite> {
  const db = new PGlite({ extensions: { vector } })
  await db.exec(SUPABASE_STUB)
  await db.exec(SUPABASE_PLATFORM_STUB)
  for (const path of MIGRATION_FILES) {
    if (path === options.before) break
    if (path in SKIPPED_MIGRATIONS) continue
    try {
      await db.exec(readMigrationFile(path))
    } catch (error) {
      throw new Error(`Migration ${path} failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const { rows } = await db.query<{ nspname: string }>(
    `SELECT nspname FROM pg_namespace
     WHERE nspacl IS NULL AND nspname <> ALL ($1) AND nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'`,
    [PLATFORM_SCHEMAS],
  )
  for (const { nspname } of rows) {
    await db.exec(`GRANT USAGE ON SCHEMA ${nspname} TO anon, authenticated, service_role`)
  }
  return db
}

export async function createUser(db: PGlite): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO auth.users (id) VALUES (gen_random_uuid()) RETURNING id',
  )
  return rows[0].id
}

// Runs `work` as a PostgREST request would: under the API role, with the
// caller's user id as the JWT subject. Rolled back afterwards so each call
// sees the same data.
export async function asRole<T>(
  db: PGlite,
  role: ApiRole,
  userId: string | null,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  let result: T | undefined
  let failure: unknown
  try {
    await db.transaction(async (tx) => {
      await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ''])
      await tx.exec(`SET LOCAL ROLE ${role}`)
      try {
        result = await work(tx)
      } catch (error) {
        failure = error
      }
      await tx.rollback()
    })
  } catch (error) {
    if (failure === undefined) throw error
  }
  if (failure !== undefined) throw failure
  return result as T
}
