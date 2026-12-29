// Stands in for lib/supabase.ts under `pnpm --filter @myargus/shell harness`.
// Signs in a fixture owner who already has a passkey, and serves `shell.quick_links` from an
// empty in-memory table. Pick a scenario with `?scenario=` on the first page load (kept for the
// tab in sessionStorage): ok (default) · error · one-passkey
// The knowledge module's `rpc` and live-notes table are faked too
// (fakes/knowledge-supabase.ts; ?notes=empty starts that table empty).
import { HARNESS_USER_ID } from '../fixtures'
import { knowledgeSupabase } from './knowledge-supabase'

type Scenario = 'ok' | 'error' | 'one-passkey'
type Row = Record<string, unknown>
interface QueryError { code: string; message: string }
interface QueryResult { data: unknown; error: QueryError | null }

const SCENARIO_KEY = 'shell-harness:scenario'
const requested = new URLSearchParams(window.location.search).get('scenario')
if (requested) sessionStorage.setItem(SCENARIO_KEY, requested)
const scenario = (sessionStorage.getItem(SCENARIO_KEY) ?? 'ok') as Scenario

// Unnamed passkeys, as Supabase lists them when no friendly_name was set.
const passkeys: Row[] = [
  { id: 'harness-passkey', created_at: '2026-07-14T09:00:00Z', last_used_at: '2026-10-07T21:30:00Z' },
  { id: 'harness-passkey-2', created_at: '2026-09-02T18:00:00Z' },
].slice(0, scenario === 'one-passkey' ? 1 : undefined)

const initialSession = {
  access_token: 'harness',
  token_type: 'bearer',
  user: {
    id: HARNESS_USER_ID,
    email: 'owner@example.com',
    user_metadata: { display_name: 'Harness owner' },
    created_at: '2026-01-12T00:00:00Z',
    last_sign_in_at: '2026-10-08T00:00:00Z',
  },
}
let session: typeof initialSession | null = initialSession
type AuthListener = (event: string, next: typeof initialSession | null) => void
const authListeners: AuthListener[] = []

function readError(): QueryError | null {
  if (scenario === 'error') return { code: '500', message: 'FetchError: connection to Supabase timed out' }
  return null
}

// shell.quick_links for the Home page: enough of PostgREST to list,
// upsert and delete the signed-in user's links in memory.
const quickLinks: Row[] = []
let quickLinkClock = 0

class FakeQuickLinkQuery implements PromiseLike<QueryResult> {
  private filters: [string, unknown][] = []
  private mode: 'select' | 'upsert' | 'delete' = 'select'
  private pendingUpsert: Row[] = []

  constructor(table: string) {
    if (table !== 'quick_links') throw new Error(`shell harness has no shell table ${table}`)
  }

  select() { this.mode = 'select'; return this }
  order() { return this }
  eq(column: string, value: unknown) { this.filters.push([column, value]); return this }
  upsert(rows: Row[]) { this.mode = 'upsert'; this.pendingUpsert = rows.map((row) => ({ ...row })); return this }
  delete() { this.mode = 'delete'; return this }

  private matches(row: Row) {
    return this.filters.every(([column, value]) => row[column] === value)
  }

  private async run(): Promise<QueryResult> {
    const error = readError()
    if (error) return { data: null, error }

    if (this.mode === 'upsert') {
      for (const row of this.pendingUpsert) {
        const duplicate = quickLinks.some(
          (existing) => existing.user_id === row.user_id && existing.href === row.href,
        )
        if (!duplicate) {
          quickLinks.push({ ...row, created_at: new Date(Date.UTC(2026, 11, 18, 0, 0, quickLinkClock++)).toISOString() })
        }
      }
      return { data: null, error: null }
    }

    if (this.mode === 'delete') {
      for (let index = quickLinks.length - 1; index >= 0; index -= 1) {
        if (this.matches(quickLinks[index])) quickLinks.splice(index, 1)
      }
      return { data: null, error: null }
    }

    const data = quickLinks
      .filter((row) => row.user_id === session?.user.id && this.matches(row))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map(({ id, label, href }) => ({ id, label, href }))
    return { data, error: null }
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.run().then(onfulfilled, onrejected)
  }
}

export const supabase = {
  // The knowledge module's search and live notes.
  rpc: knowledgeSupabase.rpc,
  from: (table: string) => knowledgeSupabase.from(table),
  auth: {
    async getSession() {
      return { data: { session }, error: null }
    },
    onAuthStateChange(callback: AuthListener) {
      authListeners.push(callback)
      return {
        data: {
          subscription: {
            unsubscribe() {
              const index = authListeners.indexOf(callback)
              if (index !== -1) authListeners.splice(index, 1)
            },
          },
        },
      }
    },
    passkey: {
      async list() {
        return { data: passkeys.map((row) => ({ ...row })), error: null }
      },
      async delete({ passkeyId }: { passkeyId: string }) {
        const index = passkeys.findIndex((row) => row.id === passkeyId)
        if (index !== -1) passkeys.splice(index, 1)
        return { data: null, error: null }
      },
    },
    async signOut() {
      session = null
      for (const listener of authListeners) listener('SIGNED_OUT', null)
      return { error: null }
    },
  },
  schema(name: string) {
    if (name === 'shell') return { from: (table: string) => new FakeQuickLinkQuery(table) }
    throw new Error(`shell harness only fakes the shell schema, not ${name}`)
  },
}
