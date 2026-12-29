// Stands in for lib/supabase.ts under `pnpm --filter @myargus/reader harness`.
// Signs in a fixture owner and serves the `reader` schema from an in-memory copy of
// ../fixtures.ts. Pick a scenario with `?scenario=` on the first page load (kept for the
// tab in sessionStorage):
//   ok (default) · empty · signedout · slow
import { ARTICLES, ARTICLE_BODIES, ARTICLE_LABELS, HARNESS_USER_ID, HIGHLIGHTS, LABELS } from '../fixtures'

type Scenario = 'ok' | 'empty' | 'signedout' | 'slow'
type Row = Record<string, unknown>
interface QueryResult { data: unknown; error: { message: string } | null }

const SCENARIO_KEY = 'reader-harness:scenario'
const requested = new URLSearchParams(window.location.search).get('scenario')
if (requested) sessionStorage.setItem(SCENARIO_KEY, requested)
const scenario = (sessionStorage.getItem(SCENARIO_KEY) ?? 'ok') as Scenario

const articles: Row[] = scenario === 'empty' ? [] : ARTICLES.map((row) => ({ ...row, content_html: ARTICLE_BODIES[row.id] ?? '<p>Fixture body.</p>' }))
const labels: Row[] = LABELS.map((row) => ({ ...row }))
const articleLabels: Row[] = ARTICLE_LABELS.map((row) => ({ ...row }))
const highlights: Row[] = HIGHLIGHTS.map((row) => ({ ...row }))

const session = {
  access_token: 'harness',
  token_type: 'bearer',
  user: { id: HARNESS_USER_ID, email: 'owner@example.com' },
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Predicate = (row: Row) => boolean

class FakeQuery implements PromiseLike<QueryResult> {
  private predicates: Predicate[] = []
  private patch: Row | null = null
  private inserted: Row | Row[] | null = null
  private deleting = false
  private max = Infinity
  private orderBy: { column: string; ascending: boolean } | null = null
  private embedsLabels = false
  private embedFilters: { relation: string; field: string; value: unknown }[] = []

  constructor(private readonly table: string) {}

  select(columns = '*') { this.embedsLabels = columns.includes('article_labels!inner'); return this }
  eq(column: string, value: unknown) {
    const [relation, field] = column.split('.')
    if (field) { this.embedFilters.push({ relation, field, value }); return this }
    this.predicates.push((row) => row[column] === value)
    return this
  }
  in(column: string, values: unknown[]) { this.predicates.push((row) => values.includes(row[column])); return this }
  is(column: string, value: unknown) { this.predicates.push((row) => (row[column] ?? null) === value); return this }
  not(column: string, _operator: string, value: unknown) { this.predicates.push((row) => (row[column] ?? null) !== value); return this }
  order(column: string, options?: { ascending?: boolean }) { this.orderBy = { column, ascending: options?.ascending ?? true }; return this }
  limit(count: number) { this.max = count; return this }
  textSearch(_column: string, query: string) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    this.predicates.push((row) => words.every((word) => String(row.title ?? '').toLowerCase().includes(word)))
    return this
  }
  update(patch: Row) { this.patch = patch; return this }
  insert(row: Row | Row[]) { this.inserted = row; return this }
  upsert(row: Row | Row[]) { this.inserted = row; return this }
  delete() { this.deleting = true; return this }

  private source() {
    if (this.table === 'articles') return articles
    if (this.table === 'labels') return labels
    if (this.table === 'article_labels') return articleLabels
    if (this.table === 'highlights') return highlights
    return []
  }

  private async run(): Promise<QueryResult> {
    if (scenario === 'slow') await sleep(60_000)
    const source = this.source()
    if (this.inserted) {
      if (Array.isArray(this.inserted)) {
        const added = this.inserted.map((item) => ({ ...item }))
        source.push(...added)
        return { data: added, error: null }
      }
      const row = { id: `new-${source.length + 1}`, created_at: new Date().toISOString(), ...this.inserted }
      source.push(row)
      return { data: row, error: null }
    }
    const rows = source.filter((row) => this.predicates.every((predicate) => predicate(row)) && this.embeddedMatch(row))
    if (this.patch) {
      for (const row of rows) Object.assign(row, this.patch)
      return { data: rows, error: null }
    }
    if (this.deleting) {
      for (const row of rows) source.splice(source.indexOf(row), 1)
      return { data: null, error: null }
    }
    const { orderBy } = this
    if (orderBy) {
      rows.sort((a, b) => String(a[orderBy.column]).localeCompare(String(b[orderBy.column])) * (orderBy.ascending ? 1 : -1))
    }
    const shaped = this.embedsLabels ? rows.map((row) => ({ ...row, article_labels: this.embeddedLabels(row) })) : rows
    return { data: shaped.slice(0, this.max), error: null }
  }

  private labelLinksFor(row: Row) {
    return articleLabels.filter((link) => link.article_id === row.id)
  }

  private embeddedMatch(row: Row) {
    return this.embedFilters.every((filter) => this.labelLinksFor(row).some((link) => link[filter.field] === filter.value))
  }

  private embeddedLabels(row: Row) {
    return this.labelLinksFor(row)
      .filter((link) => this.embedFilters.every((filter) => link[filter.field] === filter.value))
      .map((link) => ({ label_id: link.label_id }))
  }

  async single(): Promise<QueryResult> {
    const { data, error } = await this.run()
    if (error) return { data, error }
    const first = Array.isArray(data) ? data[0] : data
    return first ? { data: first, error: null } : { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } }
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.run().then(onfulfilled, onrejected)
  }
}

export const supabase = {
  auth: {
    async getSession() {
      return { data: { session: scenario === 'signedout' ? null : session }, error: null }
    },
    onAuthStateChange() {
      return { data: { subscription: { unsubscribe() {} } } }
    },
    async signInWithPasskey() {
      return { data: null, error: { message: 'The harness does not sign in' } }
    },
    async signInWithOtp() {
      return { data: {}, error: null }
    },
    async signOut() {
      return { error: null }
    },
  },
  schema(name: string) {
    if (name !== 'reader') throw new Error(`reader harness only fakes the reader schema, not ${name}`)
    return { from: (table: string) => new FakeQuery(table) }
  },
}
