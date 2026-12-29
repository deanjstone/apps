import { vi } from 'vitest'

// A chainable Supabase fake for the page tests, in the shape of the one
// shared.test.ts builds inline. Every `from()` chain is recorded, and
// awaiting it resolves to the next result queued for that table, else the
// table's standing response, else `{ data: null, error: null }`.
//
// Wire it up with:
//   vi.mock('../lib/supabase', async => (await import('../test/supabaseFake')).supabaseModule)

export interface Call {
  method: string
  args: unknown[]
}

export interface Query {
  table: string
  calls: Call[]
}

export interface Result {
  data?: unknown
  error?: { message: string } | null
}

type Response = Result | Promise<Result> | ((query: Query) => Result | Promise<Result>)

const METHODS = [
  'select', 'insert', 'update', 'delete', 'upsert',
  'eq', 'in', 'not', 'is', 'filter', 'order', 'single', 'maybeSingle',
]

const queued = new Map<string, Response[]>()
const standing = new Map<string, Response>()
export const queries: Query[] = []
/** Tables whose queries have resolved, in order, so a test can wait on a load. */
export const answered: string[] = []

function nextResponse(query: Query): Promise<Result> {
  const pending = queued.get(query.table)
  const response = pending?.length ? pending.shift()! : standing.get(query.table) ?? { data: null, error: null }
  return Promise.resolve(typeof response === 'function' ? response(query) : response)
}

function from(table: string) {
  const query: Query = { table, calls: [] }
  queries.push(query)
  const builder: Record<string, unknown> = {}
  for (const method of METHODS) {
    builder[method] = (...args: unknown[]) => {
      query.calls.push({ method, args })
      return builder
    }
  }
  builder.then = (resolve: (value: Result) => unknown, reject: (reason: unknown) => unknown) =>
    nextResponse(query).then(result => {
      answered.push(query.table)
      return resolve(result)
    }, reject)
  return builder
}

export const auth = {
  getUser: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
}

/** supabase.rpc(): resolves `{ data: null, error: null }` unless the test says otherwise. */
export const rpc = vi.fn()

export const storage = {
  upload: vi.fn(),
  createSignedUrls: vi.fn(),
}

export const supabaseModule = {
  supabase: {
    from,
    rpc,
    auth,
    storage: { from: (_bucket: string) => storage },
  },
}

/** Every result for `table` until the test says otherwise. */
export function respond(table: string, response: Response) {
  standing.set(table, response)
}

/** One-shot results for `table`, consumed in order before the standing one. */
export function queue(table: string, ...responses: Response[]) {
  queued.set(table, [...(queued.get(table) ?? []), ...responses])
}

export function queriesFor(table: string): Query[] {
  return queries.filter(q => q.table === table)
}

export function calledWith(query: Query, method: string): unknown[] | undefined {
  return query.calls.find(c => c.method === method)?.args
}

/** The queries on `table` whose chain includes `method`, such as every insert. */
export function queriesWith(table: string, method: string): Query[] {
  return queriesFor(table).filter(q => calledWith(q, method) !== undefined)
}

export function resetSupabase() {
  queued.clear()
  standing.clear()
  queries.length = 0
  answered.length = 0
  auth.getUser.mockReset().mockResolvedValue({ data: { user: { id: 'user-1' } } })
  auth.getSession.mockReset().mockResolvedValue({ data: { session: null } })
  auth.signOut.mockReset().mockResolvedValue({ error: null })
  auth.onAuthStateChange.mockReset().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } })
  rpc.mockReset().mockResolvedValue({ data: null, error: null })
  storage.upload.mockReset().mockResolvedValue({ data: {}, error: null })
  storage.createSignedUrls.mockReset().mockImplementation(async (paths: string[]) => ({
    data: paths.map(path => ({ path, signedUrl: 'https://cdn.test/photo.jpg', error: null })),
    error: null,
  }))
}

/** Records the callback each page hands useRealtimeRefresh, so a test can fire a change. */
export const realtime = {
  tables: [] as string[],
  onChange: null as (() => void) | null,
}

export const realtimeModule = {
  useRealtimeRefresh: (tables: readonly string[], onChange: () => void) => {
    realtime.tables = [...tables]
    realtime.onChange = onChange
  },
}
