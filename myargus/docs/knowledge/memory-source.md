---
title: Knowledge App — agent-memory graph source
app: knowledge
created: 2026-10-08
issue: "#91"
---

# agent-memory graph source

Settings → **Memory** → **Sync memory** pulls memory entries from agent-memory (`private-repo/apps/agent-memory`) and adds them to the graph as `source: 'memory'` nodes.

## How it works

1. `fetchMemories` (`src/ingest/memory-source.ts`) calls `POST <url>/api/listMemories` with `Authorization: Bearer <token>` and `{ limit: 500 }`. The `~/CONTEXT/02.MEMORY` markdown mirror is not read.
2. `indexMemories` (`src/ingest/memory-indexer.ts`) embeds each memory locally with the app's configured model (`Xenova/nomic-embed-text-v1` by default), stores it in PGlite, and draws `similar` edges to existing chats. agent-memory's own bge vectors are a different space and are not used.
3. Each node keeps the memory's fields in `ChatNode.metadata`: `memoryId`, `key`, `type`, `tags`, `appliesTo`, `createdAt`, `updatedAt`. Filter on `source === 'memory'`.
4. Unchanged memories are skipped by content hash. A memory forgotten upstream is removed locally, but only when `listMemories` returned fewer than 500 rows. A full page may be truncated, so nothing is pruned then.

## Local-only

Memory nodes are a cache of agent-memory and never reach Supabase:

- `DBStore.upsertChat` skips `sync_queue` for `source: 'memory'` (`isLocalOnlySource`, `src/lib/db-store.ts`).
- `flushSyncQueue` drops any queued memory payload, and strips memory node ids from the graph edges and clusters it pushes (`src/lib/sync-filter.ts`).

## Setup (per device)

The feature is disabled until both values are set.

| Setting | Where | Notes |
|---|---|---|
| URL | Settings → Memory, or build-time `VITE_MEMORY_MCP_URL` as a default | Not secret, e.g. `https://memory.example.invalid` |
| Token | Settings → Memory only, stored in `localStorage` | agent-memory's `MCP_AUTH_TOKEN`, Bitwarden item `agent-memory-auth-token` |

The token can also write and delete memories, so it is never a `VITE_` variable: those are baked into the public bundle. agent-memory sends permissive CORS headers on `/api/*`, so the browser can call it directly.

## Source filter and search merge

SearchView uses a source filter: chips per source, stored as the set of *excluded* sources in `localStorage` (`knowledge:excludedSources`), so a new source shows by default. Logic is in `src/lib/source-filter.ts`. (The knowledge graph page was removed in issue; `src/graph/elements.ts` is kept but no page renders it.)

- **Local search:** filters by source *before* top-K, so hidden sources never take result slots.
- **Supabase search** (≥5000 chats): filters `match_knowledge_chats` rows client-side, over-fetching ×3 when anything is excluded. Memory nodes are local-only and never in `knowledge_chats`, so this path adds them from the local store. Both use the app's embedding model, so their similarities are comparable.
- **agent-memory merge:** when agent-memory is configured and Memory is included, `searchWithMemory` (`src/lib/search.ts`) also calls `POST /api/searchMemories` and merges its hits by **rank** (reciprocal-rank fusion, `src/lib/rank-merge.ts`), never by score: agent-memory's bge scores aren't comparable with nomic ones, and `getSimilarityThreshold()` never applies to them. A hit whose key matches a local `memory:<key>` node collapses into it. A hit with no local node shows its content inline, labelled `ranked`, with no detail link. If agent-memory fails, the knowledge results still show, with a note.

## View harness (dev only)

`pnpm --filter @myargus/shell harness` serves the knowledge module's SearchView at `http://localhost:5175/knowledge` with fixture data. No sign-in, PGlite worker, embedding model or Supabase is involved. `vite.harness.config.ts` swaps those modules for `apps/shell/src/harness/fakes/knowledge-*.ts`. Add `?memory=on` to configure agent-memory at `https://agent-memory.harness.test`, which the browser test intercepts. `node apps/shell/harness/knowledge-check.mjs [dir]` runs the Playwright checks and writes screenshots. `vite build` uses `vite.config.ts` only, so the harness never ships.
