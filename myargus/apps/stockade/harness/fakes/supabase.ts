// Stands in for src/lib/supabase.ts under `pnpm --filter @myargus/stockade harness`.
// Signs in a fixture owner and serves the stockade schema from an in-memory copy of
// ../fixtures.ts, so the real pages run without passkeys or Supabase. Pick a scenario
// with `?scenario=` on the first page load (kept for the tab in sessionStorage):
//   ok (default) · empty (no rows) · signed-out (shows the login; any password signs in)
import { FIXTURE_TABLES, HARNESS_USER_ID } from '../fixtures'

type Row = Record<string, unknown>
type Scenario = 'ok' | 'empty' | 'signed-out'

const SCENARIO_KEY = 'stockade-harness:scenario'
const requested = new URLSearchParams(window.location.search).get('scenario')
if (requested) sessionStorage.setItem(SCENARIO_KEY, requested)
const scenario = (sessionStorage.getItem(SCENARIO_KEY) ?? 'ok') as Scenario

const tables: Record<string, Row[]> = Object.fromEntries(
  Object.entries(FIXTURE_TABLES).map(([name, rows]) => [name, scenario === 'empty' ? [] : rows.map((row) => ({ ...row }))]),
)

const session = {
  access_token: 'harness',
  token_type: 'bearer',
  user: { id: HARNESS_USER_ID, email: 'owner@example.com' },
}

type Listener = (event: string, next: typeof session | null) => void
const listeners = new Set<Listener>()
let signedIn = scenario !== 'signed-out'
const announce = (event: string) => listeners.forEach((listener) => listener(event, signedIn ? session : null))

const auth = {
  getSession: async () => ({ data: { session: signedIn ? session : null }, error: null }),
  getUser: async () => ({ data: { user: signedIn ? session.user : null }, error: null }),
  onAuthStateChange: (listener: Listener) => {
    listeners.add(listener)
    return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } }
  },
  signInWithPasskey: async () => {
    signedIn = true
    announce('SIGNED_IN')
    return { data: {}, error: null }
  },
  signInWithPassword: async ({ password }: { email: string; password: string }) => {
    if (password === 'wrong') return { data: {}, error: { message: 'Invalid login credentials' } }
    signedIn = true
    announce('SIGNED_IN')
    return { data: {}, error: null }
  },
  signOut: async () => {
    signedIn = false
    announce('SIGNED_OUT')
    return { error: null }
  },
}

// The subset of PostgREST the pages use: eq, in, is, not(..., 'is', ...), order, single, and the
// `products(...)` embed on the shopping list. Writes change the in-memory copy.
function from(table: string) {
  let operation: 'select' | 'insert' | 'update' | 'delete' = 'select'
  let payload: Row | Row[] = {}
  let columns = '*'
  let single = false
  let ordering: { column: string; ascending: boolean } | null = null
  const filters: Array<(row: Row) => boolean> = []

  const run = () => {
    const rows = (tables[table] ??= [])
    if (operation === 'insert') {
      const created = (Array.isArray(payload) ? payload : [payload]).map((row, index) => ({
        id: `${table}-new-${rows.length + index + 1}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...row,
      }))
      rows.push(...created)
      return { data: single ? created[0] : created, error: null }
    }
    const matched = rows.filter((row) => filters.every((test) => test(row)))
    if (operation === 'update') {
      matched.forEach((row) => Object.assign(row, payload))
      return { data: single ? (matched[0] ?? null) : matched, error: null }
    }
    if (operation === 'delete') {
      tables[table] = rows.filter((row) => !matched.includes(row))
      return { data: null, error: null }
    }
    let result = matched.map((row) => ({ ...row }))
    if (table === 'shopping_list' && /products\(/.test(columns)) {
      result = result.map((row) => ({ ...row, products: tables.products.find((product) => product.id === row.product_id) ?? null }))
    }
    if (ordering) {
      const { column, ascending } = ordering
      result.sort((a, b) => String(a[column] ?? '').localeCompare(String(b[column] ?? '')) * (ascending ? 1 : -1))
    }
    return { data: single ? (result[0] ?? null) : result, error: null }
  }

  const builder = {
    select: (selected = '*') => {
      if (operation === 'select') columns = selected
      return builder
    },
    insert: (rows: Row | Row[]) => {
      operation = 'insert'
      payload = rows
      return builder
    },
    update: (values: Row) => {
      operation = 'update'
      payload = values
      return builder
    },
    delete: () => {
      operation = 'delete'
      return builder
    },
    eq: (column: string, value: unknown) => (filters.push((row) => row[column] === value), builder),
    in: (column: string, values: unknown[]) => (filters.push((row) => values.includes(row[column])), builder),
    is: (column: string, value: unknown) => (filters.push((row) => (row[column] ?? null) === value), builder),
    not: (column: string, test: string, value: unknown) => {
      if (test === 'is') filters.push((row) => (row[column] ?? null) !== value)
      return builder
    },
    // `quantity <= min_quantity` compares two columns, which PostgREST does not do; the page
    // filters again on the client, so the fake leaves the rows alone.
    filter: () => builder,
    order: (column: string, options: { ascending?: boolean } = {}) => {
      ordering = { column, ascending: options.ascending ?? true }
      return builder
    },
    single: () => ((single = true), builder),
    maybeSingle: () => ((single = true), builder),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve().then(run).then(resolve, reject),
  }
  return builder
}

const channel = { on: () => channel, subscribe: () => channel }

export const supabase = {
  auth,
  from,
  rpc: async () => ({ data: null, error: null }),
  channel: () => channel,
  removeChannel: async () => 'ok',
  // No photos in the fixture inventory: every row shows its icon.
  storage: { from: () => ({ upload: async () => ({ data: {}, error: null }), createSignedUrls: async () => ({ data: [], error: null }) }) },
}
