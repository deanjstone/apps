import type { PauseReason } from '../../modules/knowledge/lib/live-notes'

// The knowledge module's part of the shell harness's Supabase fake (fakes/supabase.ts delegates
// `rpc` and `from` here): the harness has fewer than ONLINE_THRESHOLD chats, so search never takes
// the Supabase path. from('knowledge_live_notes') is an in-memory table (rows in the database's
// snake_case) so the real live-notes pages and data layer run against it;
// ?notes=empty starts it empty. It resets on reload.

interface Row {
  id: string
  user_id: string
  title: string
  objective: string
  body: string
  interval_minutes: number
  last_run_at: string | null
  is_active: boolean
  consecutive_failures: number
  last_error: string | null
  last_error_at: string | null
  pause_reason: PauseReason | null
  created_at: string
  updated_at: string
}

type Result = { data: unknown; error: { message: string } | null }

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

function seedRow(id: string, fields: Partial<Row> & Pick<Row, 'title' | 'objective' | 'interval_minutes'>): Row {
  return {
    id,
    user_id: 'harness-user',
    body: '',
    last_run_at: null,
    is_active: true,
    consecutive_failures: 0,
    last_error: null,
    last_error_at: null,
    pause_reason: null,
    created_at: ago(60 * 24 * 14),
    updated_at: ago(60),
    ...fields,
  }
}

const SEED: Row[] = [
  seedRow('n1', {
    title: 'Argus memory system: open threads',
    objective: 'Track every unresolved question about the memory system across my chats, and drop ones that have since been answered.',
    body: '## Open\n- Should consolidation run per-topic or per-vault?\n- Where do vault-agent writes land before filing?\n\n## Resolved since last run\n- Reconcile timer cadence settled at 20 minutes.',
    interval_minutes: 1440,
    last_run_at: ago(180),
    created_at: ago(60 * 24 * 1),
  }),
  seedRow('n2', {
    title: 'Self-hosted hardware decisions',
    objective: 'Summarise each hardware purchase or upgrade I discussed, with the reasoning and the final choice.',
    body: '- Larger disk for the test box: chosen for sync headroom.\n- UPS: deferred, no decision yet.',
    interval_minutes: 10080,
    last_run_at: ago(4320),
    is_active: false,
    pause_reason: 'user',
    created_at: ago(60 * 24 * 2),
  }),
  seedRow('n3', {
    title: 'Sample Buddy feature ideas',
    objective: 'Collect every feature idea for Sample Buddy mentioned in chats, grouped by area, newest first.',
    body: '- Projection chart with an adjustable rate.\n- Round-up tracking.',
    interval_minutes: 720,
    last_run_at: ago(2880),
    is_active: false,
    consecutive_failures: 3,
    last_error: 'agent-engine tick: LiveNoteRefreshExecutor timed out after 120s composing objective against 4,812 chunks',
    last_error_at: ago(60),
    pause_reason: 'auto-failure',
    created_at: ago(60 * 24 * 3),
  }),
  seedRow('n4', {
    title: 'Reading list mentions',
    objective: 'List every book or long-form article I said I wanted to read.',
    body: '- The Design of Everyday Things\n- "Things you should never do" (Spolsky)',
    interval_minutes: 1440,
    last_run_at: ago(1500),
    consecutive_failures: 1,
    last_error: 'Model returned an empty body; previous body kept.',
    last_error_at: ago(30),
    created_at: ago(60 * 24 * 4),
  }),
  seedRow('n5', {
    title: 'Passkey rollout notes',
    objective: 'Keep a running list of where passkey sign-in is wired and what is left.',
    interval_minutes: 60,
    created_at: ago(5),
  }),
]

let rows: Row[] = new URLSearchParams(window.location.search).get('notes') === 'empty' ? [] : SEED.map((row) => ({ ...row }))
let nextId = 100

class LiveNotesQuery implements PromiseLike<Result> {
  private action: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private payload: Record<string, unknown> = {}
  private filters: Array<[string, unknown]> = []
  private ascending = true
  private returning = false

  select() { this.returning = true; return this }
  insert(row: Record<string, unknown>) { this.action = 'insert'; this.payload = row; return this }
  update(patch: Record<string, unknown>) { this.action = 'update'; this.payload = patch; return this }
  delete() { this.action = 'delete'; return this }
  eq(column: string, value: unknown) { this.filters.push([column, value]); return this }
  order(_column: string, options: { ascending: boolean }) { this.ascending = options.ascending; return this }

  single(): Promise<Result> { return Promise.resolve(this.run('single')) }
  maybeSingle(): Promise<Result> { return Promise.resolve(this.run('maybe')) }
  then<T, U>(resolve: (value: Result) => T | PromiseLike<T>, reject?: (reason: unknown) => U | PromiseLike<U>) {
    return Promise.resolve(this.run('many')).then(resolve, reject)
  }

  private matches(row: Row) {
    const fields = new Map(Object.entries(row))
    return this.filters.every(([column, value]) => fields.get(column) === value)
  }

  private run(shape: 'single' | 'maybe' | 'many'): Result {
    let affected: Row[]
    if (this.action === 'insert') {
      const created: Row = {
        ...seedRow(`n${nextId++}`, { title: '', objective: '', interval_minutes: 0 }),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...this.payload,
      }
      rows = [...rows, created]
      affected = [created]
    } else if (this.action === 'update') {
      affected = rows.filter((row) => this.matches(row)).map((row) => ({ ...row, ...this.payload, updated_at: new Date().toISOString() }))
      rows = rows.map((row) => affected.find((updated) => updated.id === row.id) ?? row)
    } else if (this.action === 'delete') {
      rows = rows.filter((row) => !this.matches(row))
      return { data: null, error: null }
    } else {
      affected = rows.filter((row) => this.matches(row))
      affected.sort((a, b) => (this.ascending ? 1 : -1) * a.created_at.localeCompare(b.created_at))
    }
    if (shape === 'many') return { data: this.returning || this.action === 'select' ? affected : null, error: null }
    if (shape === 'maybe') return { data: affected[0] ?? null, error: null }
    return affected.length === 1
      ? { data: affected[0], error: null }
      : { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } }
  }
}

export const knowledgeSupabase = {
  async rpc(): Promise<{ data: unknown[]; error: null }> {
    return { data: [], error: null }
  },
  from(table: string) {
    if (table !== 'knowledge_live_notes') throw new Error(`harness supabase fake has no table ${table}`)
    return new LiveNotesQuery()
  },
}
