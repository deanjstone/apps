import type { PGlite } from '@electric-sql/pglite'
import { asRole, type ApiRole } from './supabase-pglite'

// The RLS expectations for every app table in the migrations (modelled
// on private-repo). Each entry targets one fixture row owned by OWNER and says
// which personas may run each operation on it:
//   owner   = the signed-in user who owns the row
//   other   = a different signed-in user
//   anon    = no session
//   service = the service role (bypasses RLS, still needs grants)
//
// - select: can the persona read the owner's row?
// - insert: can the persona create a new row in the owner's scope?
// - update: can the persona change the owner's row?
// - delete: can the persona delete the owner's row?
//
// rls-guard.test.ts fails if an app table has no entry here, so a new table
// has to state its isolation rules before it ships.

export type Persona = 'owner' | 'other' | 'anon' | 'service'
export type Operation = 'select' | 'insert' | 'update' | 'delete'

export const PERSONAS: Persona[] = ['owner', 'other', 'anon', 'service']
export const OPERATIONS: Operation[] = ['select', 'insert', 'update', 'delete']

export const OWNER = '00000000-0000-4000-a000-00000000000a'
export const OTHER = '00000000-0000-4000-a000-00000000000c'

export const ID = {
  articleOwner: '10000000-0000-4000-a000-00000000000a',
  articleOwner2: '10000000-0000-4000-a000-0000000000a2',
  articleOther: '10000000-0000-4000-a000-00000000000c',
  labelOwner: '20000000-0000-4000-a000-00000000000a',
  labelOther: '20000000-0000-4000-a000-00000000000c',
  feedOwner: '30000000-0000-4000-a000-00000000000a',
  highlightOwner: '40000000-0000-4000-a000-00000000000a',
  planOwner: '50000000-0000-4000-a000-00000000000a',
  stepOwner: '60000000-0000-4000-a000-00000000000a',
  locationOwner: '70000000-0000-4000-a000-00000000000a',
  categoryOwner: '71000000-0000-4000-a000-00000000000a',
  itemOwner: '72000000-0000-4000-a000-00000000000a',
  productOwner: '73000000-0000-4000-a000-00000000000a',
  attachmentOwner: '74000000-0000-4000-a000-00000000000a',
  shoppingOwner: '75000000-0000-4000-a000-00000000000a',
  locationOwner2: '70000000-0000-4000-a000-0000000000a2',
  locationOther: '70000000-0000-4000-a000-00000000000c',
  categoryOther: '71000000-0000-4000-a000-00000000000c',
  liveNoteOwner: '80000000-0000-4000-a000-00000000000a',
  productOther: '73000000-0000-4000-a000-00000000000c',
  apiTokenOwner: '90000000-0000-4000-a000-00000000000a',
  apiTokenOther: '90000000-0000-4000-a000-00000000000c',
  quickLinkOwner: 'a0000000-0000-4000-a000-00000000000a',
  quickLinkOther: 'a0000000-0000-4000-a000-00000000000c',
} as const

const PERSONA_ROLE: Record<Persona, { role: ApiRole; userId: string | null }> = {
  owner: { role: 'authenticated', userId: OWNER },
  other: { role: 'authenticated', userId: OTHER },
  anon: { role: 'anon', userId: null },
  service: { role: 'service_role', userId: null },
}

export interface TableExpectation {
  /** WHERE clause matching the owner's fixture row. */
  where: string
  /** SET clause for the update check: a no-op write. */
  touch: string
  /** `(columns) VALUES (...)` for a new row in the owner's scope. */
  insert: string
  allowed: Record<Operation, Persona[]>
  /** Why the access pattern is what it is, when it is not plain owner-only. */
  note?: string
}

const OWNER_ONLY: Record<Operation, Persona[]> = {
  select: ['owner', 'service'],
  insert: ['owner', 'service'],
  update: ['owner', 'service'],
  delete: ['owner', 'service'],
}

export const RLS_MATRIX: Record<string, TableExpectation> = {
  'reader.articles': {
    where: `id = '${ID.articleOwner}'`,
    touch: 'user_id = user_id',
    insert: `(user_id, url) VALUES ('${OWNER}', 'https://example.com/new')`,
    allowed: OWNER_ONLY,
  },
  'reader.labels': {
    where: `id = '${ID.labelOwner}'`,
    touch: 'user_id = user_id',
    insert: `(user_id, name) VALUES ('${OWNER}', 'new')`,
    allowed: OWNER_ONLY,
  },
  'reader.article_labels': {
    where: `article_id = '${ID.articleOwner}' AND label_id = '${ID.labelOwner}'`,
    touch: 'label_id = label_id',
    insert: `(article_id, label_id) VALUES ('${ID.articleOwner2}', '${ID.labelOwner}')`,
    allowed: OWNER_ONLY,
    note: 'No user_id: owned through the article, and the label must be the same user’s.',
  },
  'reader.feeds': {
    where: `id = '${ID.feedOwner}'`,
    touch: 'user_id = user_id',
    insert: `(user_id, feed_url) VALUES ('${OWNER}', 'https://example.com/new.xml')`,
    allowed: OWNER_ONLY,
  },
  'reader.highlights': {
    where: `id = '${ID.highlightOwner}'`,
    touch: 'user_id = user_id',
    insert: `(article_id, user_id, text) VALUES ('${ID.articleOwner}', '${OWNER}', 'new')`,
    allowed: OWNER_ONLY,
  },
  'reader.api_tokens': {
    where: `id = '${ID.apiTokenOwner}'`,
    touch: 'revoked_at = revoked_at',
    insert: `(user_id, name, token_hash) VALUES ('${OWNER}', 'New', 'hash-new')`,
    allowed: OWNER_ONLY,
    note: 'Service role reads a digest and touches last_used_at; the owner mints and revokes in Settings.',
  },
  'plans.plans': {
    where: `id = '${ID.planOwner}'`,
    touch: 'title = title',
    insert: `(user_id, slug, title) VALUES ('${OWNER}', 'new-plan', 'New')`,
    allowed: { select: ['owner', 'service'], insert: ['service'], update: ['service'], delete: ['service'] },
    note: 'agent-engine publishes with the service role; the owner only reads (ADR-010).',
  },
  'plans.plan_steps': {
    where: `id = '${ID.stepOwner}'`,
    touch: 'completed_at = completed_at',
    insert: `(plan_id, position, title) VALUES ('${ID.planOwner}', 1, 'New')`,
    allowed: { select: ['owner', 'service'], insert: ['service'], update: ['owner', 'service'], delete: ['service'] },
    note: 'The owner may only check steps off: UPDATE is granted on completed_at alone.',
  },
  'stockade.locations': {
    where: `id = '${ID.locationOwner}'`,
    touch: 'user_id = user_id',
    insert: `(user_id, name) VALUES ('${OWNER}', 'New')`,
    allowed: OWNER_ONLY,
  },
  'stockade.categories': {
    where: `id = '${ID.categoryOwner}'`,
    touch: 'user_id = user_id',
    insert: `(user_id, name) VALUES ('${OWNER}', 'New')`,
    allowed: OWNER_ONLY,
  },
  'stockade.items': {
    where: `id = '${ID.itemOwner}'`,
    touch: 'user_id = user_id',
    insert: `(user_id, name, location_id) VALUES ('${OWNER}', 'New', '${ID.locationOwner}')`,
    allowed: OWNER_ONLY,
  },
  'stockade.products': {
    where: `id = '${ID.productOwner}'`,
    touch: 'user_id = user_id',
    insert: `(user_id, name, category_id) VALUES ('${OWNER}', 'New', '${ID.categoryOwner}')`,
    allowed: OWNER_ONLY,
  },
  'stockade.attachments': {
    where: `id = '${ID.attachmentOwner}'`,
    touch: 'user_id = user_id',
    insert: `(user_id, entity_type, entity_id, storage_path) VALUES ('${OWNER}', 'item', '${ID.itemOwner}', '${OWNER}/items/${ID.itemOwner}/2.jpg')`,
    allowed: OWNER_ONLY,
  },
  'stockade.shopping_list': {
    where: `id = '${ID.shoppingOwner}'`,
    touch: 'user_id = user_id',
    insert: `(user_id, product_id) VALUES ('${OWNER}', '${ID.productOwner}')`,
    allowed: OWNER_ONLY,
  },
  'public.knowledge_chats': {
    where: `id = 'chat-owner'`,
    touch: 'user_id = user_id',
    insert: `(id, title, user_id) VALUES ('chat-new', 'New', '${OWNER}')`,
    allowed: OWNER_ONLY,
  },
  'public.knowledge_chunks': {
    where: `id = 'chunk-owner'`,
    touch: 'user_id = user_id',
    insert: `(id, chat_id, chunk_index, text, user_id) VALUES ('chunk-new', 'chat-owner', 1, 'x', '${OWNER}')`,
    allowed: OWNER_ONLY,
  },
  'public.knowledge_entities': {
    where: `id = 'entity-owner'`,
    touch: 'user_id = user_id',
    insert: `(id, label, user_id) VALUES ('entity-new', 'New', '${OWNER}')`,
    allowed: OWNER_ONLY,
  },
  'public.knowledge_chat_entities': {
    where: `chat_id = 'chat-owner' AND entity_id = 'entity-owner'`,
    touch: 'user_id = user_id',
    insert: `(chat_id, entity_id, user_id) VALUES ('chat-owner', 'entity-owner-2', '${OWNER}')`,
    allowed: OWNER_ONLY,
  },
  'public.knowledge_graph_edges': {
    where: `from_id = 'chat-owner' AND to_id = 'chat-owner-2'`,
    touch: 'user_id = user_id',
    insert: `(from_id, to_id, edge_type, weight, user_id) VALUES ('chat-owner', 'chat-new', 'similar', 0.5, '${OWNER}')`,
    allowed: OWNER_ONLY,
  },
  'public.knowledge_clusters': {
    where: `id = 'cluster-owner'`,
    touch: 'user_id = user_id',
    insert: `(id, label, chat_ids, user_id) VALUES ('cluster-new', 'New', '{chat-owner}', '${OWNER}')`,
    allowed: OWNER_ONLY,
  },
  'public.knowledge_index_state': {
    where: `file_path = '/owner.json'`,
    touch: 'user_id = user_id',
    insert: `(file_path, file_hash, user_id) VALUES ('/new.json', 'h', '${OWNER}')`,
    allowed: OWNER_ONLY,
  },
  'public.knowledge_live_notes': {
    where: `id = '${ID.liveNoteOwner}'`,
    touch: 'user_id = user_id',
    insert: `(user_id, title, objective, interval_minutes) VALUES ('${OWNER}', 'New', 'Objective', 60)`,
    allowed: OWNER_ONLY,
  },
  'shell.quick_links': {
    where: `id = '${ID.quickLinkOwner}'`,
    touch: 'label = label',
    insert: `(user_id, label, href) VALUES ('${OWNER}', 'New', 'https://example.com/new')`,
    allowed: OWNER_ONLY,
  },
}

// One row per table owned by OWNER, plus the other user's rows the
// cross-user tests point at. Inserted as the superuser, so RLS doesn't apply.
export async function seedFixture(db: PGlite): Promise<void> {
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${OWNER}'), ('${OTHER}');

    INSERT INTO reader.articles (id, user_id, url) VALUES
      ('${ID.articleOwner}', '${OWNER}', 'https://example.com/a'),
      ('${ID.articleOwner2}', '${OWNER}', 'https://example.com/a2'),
      ('${ID.articleOther}', '${OTHER}', 'https://example.com/c');
    INSERT INTO reader.labels (id, user_id, name) VALUES
      ('${ID.labelOwner}', '${OWNER}', 'mine'),
      ('${ID.labelOther}', '${OTHER}', 'theirs');
    INSERT INTO reader.article_labels (article_id, label_id) VALUES ('${ID.articleOwner}', '${ID.labelOwner}');
    INSERT INTO reader.feeds (id, user_id, feed_url) VALUES ('${ID.feedOwner}', '${OWNER}', 'https://example.com/feed.xml');
    INSERT INTO reader.highlights (id, article_id, user_id, text)
      VALUES ('${ID.highlightOwner}', '${ID.articleOwner}', '${OWNER}', 'quote');

    INSERT INTO plans.plans (id, user_id, slug, title) VALUES ('${ID.planOwner}', '${OWNER}', 'owner-plan', 'Plan');
    INSERT INTO plans.plan_steps (id, plan_id, position, title) VALUES ('${ID.stepOwner}', '${ID.planOwner}', 0, 'Step');

    INSERT INTO stockade.locations (id, user_id, name) VALUES
      ('${ID.locationOwner}', '${OWNER}', 'Garage'),
      ('${ID.locationOwner2}', '${OWNER}', 'Shed'),
      ('${ID.locationOther}', '${OTHER}', 'Their garage');
    INSERT INTO stockade.categories (id, user_id, name) VALUES
      ('${ID.categoryOwner}', '${OWNER}', 'Tools'),
      ('${ID.categoryOther}', '${OTHER}', 'Their tools');
    INSERT INTO stockade.items (id, user_id, name, category_id, location_id)
      VALUES ('${ID.itemOwner}', '${OWNER}', 'Drill', '${ID.categoryOwner}', '${ID.locationOwner}');
    INSERT INTO stockade.products (id, user_id, name, category_id, location_id)
      VALUES ('${ID.productOwner}', '${OWNER}', 'Screws', '${ID.categoryOwner}', '${ID.locationOwner}');
    INSERT INTO stockade.products (id, user_id, name) VALUES ('${ID.productOther}', '${OTHER}', 'Their screws');
    INSERT INTO stockade.attachments (id, user_id, entity_type, entity_id, storage_path)
      VALUES ('${ID.attachmentOwner}', '${OWNER}', 'item', '${ID.itemOwner}', '${OWNER}/items/${ID.itemOwner}/1.jpg');
    INSERT INTO stockade.shopping_list (id, user_id, product_id) VALUES ('${ID.shoppingOwner}', '${OWNER}', '${ID.productOwner}');

    INSERT INTO knowledge_chats (id, title, user_id) VALUES
      ('chat-owner', 'Mine', '${OWNER}'),
      ('chat-owner-2', 'Mine too', '${OWNER}'),
      ('chat-other', 'Theirs', '${OTHER}');
    INSERT INTO knowledge_chunks (id, chat_id, chunk_index, text, user_id)
      VALUES ('chunk-owner', 'chat-owner', 0, 'hello', '${OWNER}');
    INSERT INTO knowledge_entities (id, label, user_id) VALUES
      ('entity-owner', 'Mine', '${OWNER}'),
      ('entity-owner-2', 'Mine too', '${OWNER}'),
      ('entity-other', 'Theirs', '${OTHER}');
    INSERT INTO knowledge_chat_entities (chat_id, entity_id, user_id) VALUES ('chat-owner', 'entity-owner', '${OWNER}');
    INSERT INTO knowledge_graph_edges (from_id, to_id, edge_type, weight, user_id)
      VALUES ('chat-owner', 'chat-owner-2', 'similar', 0.9, '${OWNER}');
    INSERT INTO knowledge_clusters (id, label, chat_ids, user_id)
      VALUES ('cluster-owner', 'Mine', '{chat-owner,chat-owner-2}', '${OWNER}');
    INSERT INTO knowledge_index_state (file_path, file_hash, user_id) VALUES ('/owner.json', 'h', '${OWNER}');
  `)
}

// Seeded apart from seedFixture: the live-notes table postdates the migrations
// that tests such as knowledge-user-keys.test.ts stop short of.
export async function seedLiveNotes(db: PGlite): Promise<void> {
  await db.exec(`
    INSERT INTO knowledge_live_notes (id, user_id, title, objective, interval_minutes)
      VALUES ('${ID.liveNoteOwner}', '${OWNER}', 'Mine', 'Track my week', 1440);
  `)
}

// The same split, for reader.api_tokens: it postdates the Oct snapshot
// knowledge-user-keys.test.ts loads, so seedFixture cannot create it.
export async function seedApiTokens(db: PGlite): Promise<void> {
  await db.exec(`
    INSERT INTO reader.api_tokens (id, user_id, name, token_hash) VALUES
      ('${ID.apiTokenOwner}', '${OWNER}', 'iPhone', 'hash-owner'),
      ('${ID.apiTokenOther}', '${OTHER}', 'Theirs', 'hash-other');
  `)
}

// Seeded apart for the same reason as reader.api_tokens: shell.quick_links
// postdates the Oct snapshot the knowledge-user-keys tests load.
export async function seedQuickLinks(db: PGlite): Promise<void> {
  await db.exec(`
    INSERT INTO shell.quick_links (id, user_id, label, href) VALUES
      ('${ID.quickLinkOwner}', '${OWNER}', 'Grafana', 'https://example.com/owner'),
      ('${ID.quickLinkOther}', '${OTHER}', 'Theirs', 'https://example.com/other');
  `)
}

export function operationSql(table: string, expectation: TableExpectation, operation: Operation): string {
  switch (operation) {
    case 'select':
      return `SELECT 1 FROM ${table} WHERE ${expectation.where}`
    case 'insert':
      return `INSERT INTO ${table} ${expectation.insert}`
    case 'update':
      return `UPDATE ${table} SET ${expectation.touch} WHERE ${expectation.where}`
    case 'delete':
      return `DELETE FROM ${table} WHERE ${expectation.where}`
  }
}

// Errors that mean "the database said no". Anything else (a typo in the
// matrix, a constraint the fixture trips) fails the test instead of passing
// as a denial.
const DENIAL = /permission denied|row-level security/

// Runs `sql` as the persona, rolled back. Allowed means it touched a row:
// a SELECT that sees the row, or a write that affects one.
export async function isAllowed(db: PGlite, persona: Persona, sql: string): Promise<boolean> {
  const { role, userId } = PERSONA_ROLE[persona]
  try {
    return await asRole(db, role, userId, async (tx) => {
      const result = await tx.query(sql)
      return (result.affectedRows ?? 0) > 0 || result.rows.length > 0
    })
  } catch (error) {
    if (error instanceof Error && DENIAL.test(error.message)) return false
    throw error
  }
}

export async function runAs<T>(
  db: PGlite,
  persona: Persona,
  work: Parameters<typeof asRole<T>>[3],
): Promise<T> {
  const { role, userId } = PERSONA_ROLE[persona]
  return asRole(db, role, userId, work)
}
