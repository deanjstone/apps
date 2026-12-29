---
title: Knowledge App — Implementation Plan
status: approved
app: knowledge
subdomain: knowledge.example.invalid (retired, issue; now example.invalid/knowledge/)
created: 2026-06-23
---

# Knowledge App — Implementation Plan

> **Superseded in part:** the standalone `knowledge.example.invalid` Pages project and its build are retired. The app ships at `example.invalid/knowledge/` (ADR-008). Hostname references below are historical.

Turns AI chat exports (Claude, ChatGPT, Gemini) into a semantic knowledge graph accessible at `knowledge.example.invalid`. Replaces Obsidian as the primary AI-conversation archive and surfaces relationships, entities, and topic clusters that manual tagging never would.

---

## App Position in Monorepo

```text
myargus/
├── apps/
│   ├── shell/              ← existing
│   └── knowledge/          ← this app
├── packages/
│   ├── ui/                 ← shared components
│   └── db/                 ← shared Supabase types
└── docs/
    └── knowledge/          ← this doc
```

Deployed as a separate Cloudflare Pages app at `knowledge.example.invalid`. Shares the same Supabase project (ADR-004) and passkey auth (ADR-005/006).

---

## Tech Stack

| Layer | Choice | Reason |
|---|---|---|
| Frontend | Vite + React + Tailwind | Monorepo standard |
| Local DB | PGlite (WASM, OPFS persistence) | Offline-first, no install |
| Cloud DB | Supabase PostgreSQL + pgvector | Sync target, fast ANN |
| Embeddings | Transformers.js (`Xenova/nomic-embed-text-v1`) | Local ONNX, no server |
| NER | Transformers.js (`Xenova/bert-base-NER`) | Same worker as embeddings |
| Graph (runtime) | graphology | In-memory traversal + Louvain |
| Graph (offline store) | JSON → IndexedDB | No ANN needed for edges |
| Graph (cloud store) | Supabase `graph_edges` table | Sync target |
| Graph UI | Cytoscape.js | Better interactive UX than D3 |
| Offline vector search | Linear cosine scan | Fast enough under ~5k chats |
| Build | esbuild (via Vite) | Monorepo standard |
| Hosting | Cloudflare Pages | Existing example.invalid pattern |

---

## Worker Architecture

Two dedicated Web Workers to keep the main thread free:

```text
Main Thread
  ├── React UI
  ├── postMessage ──► DB Worker (PGlite)
  │                       └── OPFS persistence
  └── postMessage ──► Embed Worker (Transformers.js)
                          ├── nomic-embed-text-v1
                          └── bert-base-NER
                          └── model cache: .ai-knowledge/models/ (OPFS)
```

Workers communicate via a typed message protocol. The main thread never blocks on DB queries or model inference.

---

## Supabase Schema

Run once against the shared Supabase project. Migration file: `packages/db/migrations/003_knowledge.sql`.

```sql
create extension if not exists vector;

create table knowledge_chats (
  id           text primary key,
  title        text not null,
  date         date,
  source       text,          -- 'claude' | 'chatgpt' | 'gemini'
  summary      text,
  tags         text[],
  embedding    vector(768),
  inserted_at  timestamptz default now(),
  updated_at   timestamptz default now()
);

create table knowledge_chunks (
  id           text primary key,
  chat_id      text references knowledge_chats(id) on delete cascade,
  chunk_index  int,
  text         text,
  embedding    vector(768)
);

create table knowledge_entities (
  id      text primary key,
  label   text not null,
  type    text,              -- PER | ORG | LOC | MISC | TECH | PROJECT
  aliases text[]
);

create table knowledge_chat_entities (
  chat_id   text references knowledge_chats(id)    on delete cascade,
  entity_id text references knowledge_entities(id) on delete cascade,
  primary key (chat_id, entity_id)
);

create table knowledge_graph_edges (
  from_id   text not null,
  to_id     text not null,
  edge_type text not null,  -- similar | mentions | belongs_to | continues | theme
  weight    float,
  primary key (from_id, to_id, edge_type)
);

create table knowledge_clusters (
  id       text primary key,
  label    text,
  chat_ids text[],
  updated_at timestamptz default now()
);

create table knowledge_index_state (
  file_path  text primary key,
  file_hash  text,
  indexed_at timestamptz default now()
);

-- HNSW indexes for fast ANN search (online path)
create index on knowledge_chats  using hnsw (embedding vector_cosine_ops);
create index on knowledge_chunks using hnsw (embedding vector_cosine_ops);

-- Supabase RPC for semantic chat search
create or replace function match_knowledge_chats(
  query_embedding vector(768),
  match_threshold float default 0.78,
  match_count     int   default 10
)
returns table(id text, title text, date date, source text, similarity float)
language sql as $$
  select
    id, title, date, source,
    1 - (embedding <=> query_embedding) as similarity
  from knowledge_chats
  where 1 - (embedding <=> query_embedding) > match_threshold
  order by embedding <=> query_embedding
  limit match_count;
$$;
```

---

## Local PGlite Schema

Same shape as Supabase minus the vector column type (stored as `jsonb` for offline linear scan):

```sql
create table chats (
  id          text primary key,
  title       text not null,
  date        text,
  source      text,
  summary     text,
  tags        text,           -- JSON array string
  embedding   text,           -- JSON float[] string
  indexed_at  text
);

create table chunks (
  id          text primary key,
  chat_id     text,
  chunk_index int,
  text        text,
  embedding   text            -- JSON float[] string
);

create table index_state (
  file_path  text primary key,
  file_hash  text,
  indexed_at text
);

create table sync_queue (
  id         integer primary key,
  table_name text,
  record_id  text,
  operation  text,
  payload    text,            -- JSON string
  created_at text
);
```

Entities, graph edges, and clusters are stored in IndexedDB as JSON (not PGlite) — they're traversed, not queried with SQL.

---

## Ingest Pipeline

```text
Input: markdown file (drag/drop or file picker)

1. Parse
   - Extract frontmatter: title, date, source
   - Split into user/assistant message blocks

2. Chunk
   - Target: 500–1000 tokens, preserve message boundaries
   - Produces: chunk[] with parent chat_id

3. Embed (Embed Worker)
   - embed(chat summary) → float[768]   → chat.embedding
   - embed(chunk.text)  → float[768]   → chunk.embedding

4. NER (Embed Worker, same pipeline)
   - ner(full text) → Entity[]
   - Deduplicate against existing entities

5. Store (DB Worker)
   - Upsert: chats, chunks, entities, chat_entities → PGlite
   - Append: sync_queue entries for all upserted records
   - Update: index_state with file hash

6. Edge generation
   - Query PGlite: top-10 similar chats (cosine linear scan)
   - Write: graph_edges JSON (type: similar, weight: cosine score)

7. Sync flush (if online)
   - Flush sync_queue → Supabase
   - Write graph_edges → Supabase knowledge_graph_edges

8. Backlink generation
   - Read graph_edges for this chat
   - Produce: Related Conversations section (displayed in UI, not written to files)
```

---

## Offline Vector Search (Linear Scan)

Threshold for switching between local and Supabase:

- **< 5,000 chats** → local linear scan (target: < 100ms)
- **≥ 5,000 chats** → Supabase pgvector HNSW (requires connection)

```ts
function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, magA = 0, magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot  += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}
```

The DB Worker caches all embeddings in memory after first load. Subsequent searches skip the PGlite read.

---

## Sync Protocol

### Write path (local → Supabase)

Every write to PGlite also appends a `sync_queue` row (same transaction). On connect:

```ts
window.addEventListener("online", flushSyncQueue);

async function flushSyncQueue() {
  const rows = await db.query("select * from sync_queue order by id limit 100");
  for (const row of rows) {
    await supabase.from(`knowledge_${row.table_name}`).upsert(JSON.parse(row.payload));
    await db.query("delete from sync_queue where id = $1", [row.id]);
  }
  // Graph edges and clusters are synced separately from IndexedDB
  await syncGraphEdges();
  await syncClusters();
}
```

### Pull path (Supabase → local)

On connect, pull chats newer than last sync timestamp (stored in localStorage):

```ts
async function pullFromSupabase() {
  const since = localStorage.getItem("last_sync") ?? "1970-01-01";
  const { data } = await supabase
    .from("knowledge_chats")
    .select("*")
    .gt("updated_at", since);
  for (const chat of data ?? []) {
    await db.query("insert into chats ... on conflict do update ...");
  }
  localStorage.setItem("last_sync", new Date().toISOString());
}
```

Multi-device flow: device A indexes → syncs to Supabase → device B pulls on next connect.

---

## Graph + Clustering

### graphology load

On app start, load all edges from IndexedDB into graphology:

```ts
import Graph from "graphology";
import { louvain } from "graphology-communities-louvain";

const graph = new Graph();
const edges = await idb.get("graph_edges") ?? [];
for (const e of edges) {
  if (!graph.hasNode(e.from)) graph.addNode(e.from);
  if (!graph.hasNode(e.to))   graph.addNode(e.to);
  graph.addEdge(e.from, e.to, { weight: e.weight, type: e.edge_type });
}
```

### Louvain (stable)

Run with `randomWalk: false` to get deterministic results on the same graph state:

```ts
const communities = louvain(graph, { randomWalk: false });
```

Re-cluster only when new edges exceed a threshold (e.g., 50 new chats since last run). Write results to IndexedDB and sync to Supabase.

### Cluster labels

Derive from the most-mentioned entity across all chats in the cluster:

```ts
function deriveLabel(chatIds: string[], entityIndex: EntityIndex): string {
  const counts = new Map<string, number>();
  for (const id of chatIds) {
    for (const entity of entityIndex[id] ?? []) {
      counts.set(entity.label, (counts.get(entity.label) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Uncategorised";
}
```

---

## App Directory Structure

```text
apps/knowledge/
├── index.html
├── vite.config.ts
├── tsconfig.json              ← extends ../../tsconfig.base.json
├── .env.example
├── public/
│   └── manifest.json          ← PWA manifest
├── src/
│   ├── main.tsx
│   ├── App.tsx                ← routes + auth gate (shared pattern with shell)
│   ├── lib/
│   │   ├── supabase.ts        ← singleton client
│   │   ├── idb.ts             ← IndexedDB helpers (graph, clusters)
│   │   ├── sync.ts            ← flush + pull
│   │   └── chat-count.ts      ← local count → switch offline/online search
│   ├── workers/
│   │   ├── db.worker.ts       ← PGlite, all SQL ops
│   │   └── embed.worker.ts    ← Transformers.js: embed + NER
│   ├── ingest/
│   │   ├── parser.ts          ← markdown → ChatNode
│   │   ├── chunker.ts         ← message-boundary chunking
│   │   └── indexer.ts         ← orchestrates pipeline steps
│   ├── graph/
│   │   ├── load.ts            ← IndexedDB → graphology
│   │   ├── traversal.ts       ← BFS, weighted path
│   │   └── louvain.ts         ← cluster + label
│   ├── search/
│   │   ├── offline.ts         ← linear cosine scan
│   │   └── online.ts          ← Supabase RPC wrapper
│   ├── components/
│   │   ├── IngestDropzone.tsx
│   │   ├── SearchBar.tsx
│   │   ├── ChatCard.tsx
│   │   ├── RelatedPanel.tsx
│   │   ├── EntityBadge.tsx
│   │   └── OfflineBanner.tsx
│   ├── views/
│   │   ├── SearchView.tsx     ← home / default
│   │   ├── ChatDetail.tsx     ← conversation + related
│   │   ├── GraphView.tsx      ← Cytoscape.js canvas
│   │   ├── EntityPage.tsx     ← entity + all mentions
│   │   ├── TimelineView.tsx   ← date-sorted + cluster bands
│   │   └── SettingsView.tsx   ← model choice, threshold, account
│   └── types/
│       └── index.ts           ← ChatNode, Chunk, Entity, GraphEdge, Cluster
└── package.json
```

---

## Implementation Phases

### Phase 1 — Foundation
- Scaffold `apps/knowledge` in monorepo (new-project skill)
- Wire Supabase client (shared env vars)
- Auth gate (reuse shell passkey pattern)
- PGlite Web Worker: init, schema, basic CRUD
- Embed Web Worker: model download on first use, embed single string
- Supabase migration `003_knowledge.sql`

Completion signal: can write a chat to PGlite and embed a string locally.

### Phase 2 — Ingest Pipeline
- Markdown parser for Claude/ChatGPT export formats
- Chunker (message-boundary, 500–1000 token target)
- Full indexer: parse → chunk → embed → NER → store → sync_queue
- `IngestDropzone` component with progress feedback
- `index_state` dedup (skip unchanged files)

Completion signal: drag a markdown file in, see it appear in PGlite.

### Phase 3 — Search
- Offline linear scan (cosine, embedding cache in Worker)
- Online Supabase RPC (`match_knowledge_chats`)
- Auto-switch at 5k chat threshold
- `SearchView` with result cards and similarity scores

Completion signal: type a query, get semantically relevant chats back.

### Phase 4 — Chat Detail + Related
- `ChatDetail` view: render conversation, metadata, tags
- `RelatedPanel`: pull top-10 similar from graph_edges, display with score
- `EntityBadge` components linking to entity pages

Completion signal: open a chat, see related chats in the sidebar.

### Phase 5 — Graph View
- Load graphology from IndexedDB on app start
- Generate similarity edges during ingest (Phase 2 adds edge data, this renders it)
- `GraphView` with Cytoscape.js: nodes coloured by cluster, edges weighted by similarity
- Click node → navigate to `ChatDetail`

Completion signal: interactive graph renders all indexed chats.

### Phase 6 — Entities + Timeline
- `EntityPage`: auto-generated from NER data; list all mentions with excerpts
- Entity index page: all entities sorted by mention count
- `TimelineView`: date-sorted list, cluster bands as section headers

Completion signal: click an entity badge → see all chats mentioning it.

### Phase 7 — Sync
- `flushSyncQueue` on `window.online`
- Pull on connect (chats + graph edges + clusters)
- `OfflineBanner` component
- Settings: last sync timestamp, manual sync trigger

Completion signal: index on device A, pull on device B.

### Phase 8 — Clustering + Labels
- Run Louvain on full graph post-ingest
- Derive cluster labels from top entities
- Store in IndexedDB + sync to Supabase
- Use cluster colours in `GraphView` and `TimelineView`
- Re-cluster trigger: every 50 new chats (configurable)

Completion signal: clusters appear with meaningful labels in graph and timeline.

### Phase 9 — PWA + Polish
- `manifest.json` + service worker (app shell caching)
- `SettingsView`: model picker, similarity threshold slider, clear index
- Model download progress UI on first embed
- Skeleton loaders, error states, empty states
- Add to Home Screen support (iOS Safari PWA)

### Phase 10 — OKF Export

The [Open Knowledge Format](https://cloud.google.com/blog/products/data-analytics/how-the-open-knowledge-format-can-improve-data-sharing) is a vendor-neutral standard for representing knowledge as markdown files with YAML frontmatter, designed for AI agents to consume as context. The knowledge app's auto-generated entity pages, chat summaries, and cluster MOCs map directly to OKF documents.

OKF is the export/interchange layer on top of the internal graph. It does not replace PGlite, graphology, or the Supabase schema — it is a human- and agent-readable projection of that graph.

#### Document types

| Knowledge app artifact | OKF `type` |
|---|---|
| Entity page (technology, project, person) | `Technology` / `Project` / `Person` |
| Chat summary | `AI Conversation` |
| Cluster / MOC | `Topic Cluster` |

#### Example entity document

```markdown
---
type: Technology
title: Supabase
tags: [database, auth, vector, edge-functions]
mentioned_in: 42
related: [pgvector, edge-functions, passkeys]
timestamp: 2026-06-23T00:00:00Z
---
# Supabase

Used across myargus projects as the primary cloud database and auth layer.

## Related Entities

- [pgvector](/entities/pgvector.md)
- [Edge Functions](/entities/edge-functions.md)

## Referenced Conversations

- [2026-06-22 — knowledge app architecture](/chats/2026-06-22-knowledge-arch.md)
```

#### Bundle structure

```text
.ai-knowledge/okf-bundle/
├── entities/
│   ├── index.md             ← all entities, sorted by mention count
│   ├── supabase.md
│   ├── hermes.md
│   └── ...
├── chats/
│   ├── index.md
│   ├── 2026-06-22-forex.md
│   └── ...
└── clusters/
    ├── index.md
    ├── ai-agents.md
    └── ...
```

Persisted to OPFS alongside PGlite data. Optionally downloadable as a ZIP from SettingsView.

#### MCP integration (private-repo bridge)

Wire the OKF bundle as MCP resources in private-repo so Claude Code agents can query it:

```text
knowledge.example.invalid/okf  →  private-repo resource endpoint
                           →  memory_search("supabase auth")
                           →  returns entity + related chats as context
```

This completes the long-term vision: the semantic graph becomes RAG context for agents without any custom protocol.

#### Delivery

- `src/lib/okf-export.ts` — `exportOKF()`: walks entities, chats, clusters → serialises to OKF markdown
- `src/lib/okf-bundle.ts` — writes bundle to OPFS, exposes ZIP download
- `SettingsView` — "Export OKF Bundle" button + last export timestamp
- private-repo wiring is a separate task in the private-repo repo (not in this app)

Completion signal: click Export, get a ZIP of OKF markdown files that renders correctly on GitHub.

---

## Settings

Stored in `localStorage`:

```ts
interface KnowledgeSettings {
  embeddingModel: "Xenova/nomic-embed-text-v1" | "Xenova/bge-small-en-v1.5" | "Xenova/bge-m3";
  similarityThreshold: number;    // default: 0.78
  topKResults: number;            // default: 10
  reclusterEvery: number;         // default: 50 (new chats)
  lastSync: string | null;        // ISO timestamp
  localChatCount: number;         // used to switch offline/online search
}
```

---

## Open Questions

- **Chat export format contract** — Claude exports differ from ChatGPT; need parser per source with a common `ChatNode` output shape. Define this before Phase 2.
- **Summary generation** — The schema has a `summary` field. Options: (a) use first N tokens of conversation, (b) run a local summarisation model via Transformers.js, (c) call Claude API when online. Decision deferred to Phase 2.
- **`continues` edge detection** — Temporal proximity + semantic similarity heuristic. Deferred to post-MVP.
- **Supabase RLS** — All `knowledge_*` tables should be row-level secured to the authenticated user's `auth.uid()`. Add policies in the migration.
- **OPFS quota** — Browsers enforce storage quotas on OPFS. Large vaults (10k+ chats with full embeddings) may hit limits. Monitor and add quota warning in SettingsView.
