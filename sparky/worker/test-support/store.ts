// In-memory stand-ins for the D1 and R2 bindings. The D1 stand-in is a real SQLite database
// (node:sqlite), so the migration and the queries run as they would in D1; the R2 stand-in is a Map.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { D1Database, D1Statement, FileBucket } from '../api.ts'

export const MIGRATIONS_DIR = join(import.meta.dirname, '../../migrations')

// Every migration, in name order, as the owner's D1 apply runs them.
const migrationFiles = () =>
  readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort()

type StatementSpec = { sql: string; values: unknown[] }

export type MemoryDatabase = D1Database & {
  raw: DatabaseSync
  /** How many SQL statements were executed (each statement in a batch counts once). */
  queries: number
}

export function createMemoryDatabase(): MemoryDatabase {
  const raw = new DatabaseSync(':memory:')
  for (const file of migrationFiles()) raw.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'))

  const specs = new WeakMap<object, StatementSpec>()
  let queries = 0

  const makeStatement = (sql: string, values: unknown[]): D1Statement => {
    const statement: D1Statement = {
      bind: (...next: unknown[]) => makeStatement(sql, next),
      run: async () => {
        queries += 1
        return raw.prepare(sql).run(...(values as never[]))
      },
      all: async <Row>() => {
        queries += 1
        return { results: raw.prepare(sql).all(...(values as never[])) as Row[] }
      },
    }
    specs.set(statement, { sql, values })
    return statement
  }

  return {
    get queries() {
      return queries
    },
    set queries(value: number) {
      queries = value
    },
    raw,
    prepare: (sql) => makeStatement(sql, []),
    batch: async (statements) => {
      raw.exec('BEGIN')
      try {
        const results = []
        for (const statement of statements) {
          const spec = specs.get(statement)
          if (spec === undefined) throw new Error('statement does not belong to this database')
          queries += 1
          results.push(raw.prepare(spec.sql).run(...(spec.values as never[])))
        }
        raw.exec('COMMIT')
        return results
      } catch (error) {
        raw.exec('ROLLBACK')
        throw error
      }
    },
  }
}

export type MemoryBucket = FileBucket & {
  keys: Map<string, ArrayBuffer>
}

export function createMemoryBucket(): MemoryBucket {
  const keys = new Map<string, ArrayBuffer>()
  return {
    keys,
    get: async (key) => {
      const value = keys.get(key)
      return value === undefined ? null : { body: new Response(value).body! }
    },
    put: async (key, value) => {
      keys.set(key, value)
    },
    delete: async (key) => {
      keys.delete(key)
    },
  }
}
