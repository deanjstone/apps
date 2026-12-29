import type { QuickLinksClient, QuickLink } from '../lib/quick-links'

export interface FakeQuickLinkRow extends QuickLink {
  user_id: string
  created_at: string
}

type NewQuickLinkRow = Omit<FakeQuickLinkRow, 'created_at'>

export interface FakeQueryError {
  code?: string
  message: string
}

export interface FakeQuickLinksServerOptions {
  /** Returned by every request (for example PGRST106 when the schema is not exposed). */
  error?: FakeQueryError | null
  upsertError?: FakeQueryError | null
  deleteError?: FakeQueryError | null
}

interface QueryResult {
  data: unknown
  error: FakeQueryError | null
}

interface QueryBuilder extends PromiseLike<QueryResult> {
  select(columns?: string): QueryBuilder
  order(column: string, options?: { ascending?: boolean }): QueryBuilder
  upsert(rows: readonly Record<string, string>[], options?: { onConflict?: string; ignoreDuplicates?: boolean }): QueryBuilder
  delete(): QueryBuilder
  eq(column: string, value: string): QueryBuilder
}

// An in-memory PostgREST stand-in for shell.quick_links, enough for the shell's
// sync paths. Rows are scoped to one signed-in user, as RLS would do.
export function createFakeQuickLinksServer(userId: string, options: FakeQuickLinksServerOptions = {}) {
  const rows: FakeQuickLinkRow[] = []
  const calls = {
    select: 0,
    upsert: [] as NewQuickLinkRow[][],
    delete: [] as string[],
  }
  let clock = 0
  const nextTimestamp = () => new Date(Date.UTC(2026, 10, 1, 0, 0, clock++)).toISOString()

  function from(table: string): QueryBuilder {
    if (table !== 'quick_links') throw new Error(`fake quick links server has no table ${table}`)
    let mode: 'select' | 'upsert' | 'delete' = 'select'
    let pendingUpsert: NewQuickLinkRow[] = []
    let deleteId: string | null = null

    const run = async (): Promise<QueryResult> => {
      if (mode === 'select') calls.select += 1
      if (options.error) return { data: null, error: options.error }

      if (mode === 'upsert') {
        if (options.upsertError) return { data: null, error: options.upsertError }
        calls.upsert.push(pendingUpsert)
        for (const row of pendingUpsert) {
          const duplicate = rows.some((existing) => existing.user_id === row.user_id && existing.href === row.href)
          if (!duplicate) rows.push({ ...row, created_at: nextTimestamp() })
        }
        return { data: null, error: null }
      }

      if (mode === 'delete') {
        if (options.deleteError) return { data: null, error: options.deleteError }
        if (deleteId) {
          calls.delete.push(deleteId)
          const index = rows.findIndex((row) => row.id === deleteId && row.user_id === userId)
          if (index !== -1) rows.splice(index, 1)
        }
        return { data: null, error: null }
      }

      const data = rows
        .filter((row) => row.user_id === userId)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map(({ id, label, href }) => ({ id, label, href }))
      return { data, error: null }
    }

    const builder: QueryBuilder = {
      select() {
        mode = 'select'
        return builder
      },
      order() {
        return builder
      },
      upsert(nextRows) {
        mode = 'upsert'
        pendingUpsert = nextRows.map((row) => ({
          id: row.id,
          user_id: row.user_id,
          label: row.label,
          href: row.href,
        }))
        return builder
      },
      delete() {
        mode = 'delete'
        return builder
      },
      eq(_column, value) {
        deleteId = value
        return builder
      },
      then(onfulfilled, onrejected) {
        return run().then(onfulfilled, onrejected)
      },
    }
    return builder
  }

  const client: QuickLinksClient = {
    schema(name: string) {
      if (name !== 'shell') throw new Error(`unexpected schema ${name}`)
      return { from }
    },
  }

  return { client, rows, calls }
}
