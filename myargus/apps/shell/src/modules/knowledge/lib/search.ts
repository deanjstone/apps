import { embedClient } from './embed-client'
import { db } from './db-client'
import { supabase } from '@/lib/supabase'
import { getMemoryMcpConfig, getSimilarityThreshold } from './settings'
import { filterBySource } from './source-filter'
import { mergeByRank } from './rank-merge'
import type { SearchResult } from '../types'
import { cosineSimilarity } from '../ingest/similarity'
import { memoryNodeId, searchMemories, MEMORY_SEARCH_LIMIT, type MemoryMcpConfig } from '../ingest/memory-source'
import type { Session } from '@supabase/supabase-js'

export const ONLINE_THRESHOLD = 5000

// match_knowledge_chats has no source parameter, so when a source is excluded the
// Supabase path asks for more rows and filters client-side to keep top-K full.
const SUPABASE_OVERFETCH = 3

type EmbeddingEntry = { id: string; source: string; embedding: number[] }

let embeddingCache: EmbeddingEntry[] | null = null

export function invalidateEmbeddingCache() {
  embeddingCache = null
}

async function loadEmbeddingCache(): Promise<EmbeddingEntry[]> {
  if (!embeddingCache) {
    embeddingCache = await db.getAllEmbeddings()
  }
  return embeddingCache
}

async function localSearch(
  queryEmbedding: number[],
  topK: number,
  include: (source: string) => boolean,
): Promise<SearchResult[]> {
  const all = await loadEmbeddingCache()
  // Filter before ranking so an excluded source never takes a top-K slot.
  const scored = all
    .filter(entry => include(entry.source))
    .map(({ id, embedding }) => ({ id, similarity: cosineSimilarity(queryEmbedding, embedding) }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK)
  if (scored.length === 0) return []

  const metaById = new Map((await db.getChatsById(scored.map(s => s.id))).map(chat => [chat.id, chat]))
  return scored.flatMap(({ id, similarity }): SearchResult[] => {
    const meta = metaById.get(id)
    return meta ? [{ id, title: meta.title, date: meta.date, source: meta.source, similarity }] : []
  })
}

// match_knowledge_chats filters on auth.uid() from the caller's JWT and declares no
// user_id parameter; PostgREST rejects an RPC call carrying an argument it doesn't declare.
// match_threshold is declared, with a 0.78 default, so it is always passed: omitting it
// would stop an owner who lowers the similarity setting from seeing anything under 0.78.
async function supabaseSearch(
  queryEmbedding: number[],
  topK: number,
  excluded: ReadonlySet<string>,
): Promise<SearchResult[]> {
  const { data, error } = await supabase.rpc('match_knowledge_chats', {
    query_embedding: queryEmbedding,
    match_threshold: getSimilarityThreshold(),
    match_count: excluded.size > 0 ? topK * SUPABASE_OVERFETCH : topK,
  })
  if (error) throw new Error(error.message)
  const rows = (data as Array<{ id: string; title: string; date: string; source: string; similarity: number }>)
    .map(row => ({ id: row.id, title: row.title, date: row.date, source: row.source, similarity: row.similarity }))
  return filterBySource(rows, excluded)
}

export interface SearchOptions {
  topK?: number
  /** Sources to leave out (see lib/source-filter.ts). */
  excludedSources?: ReadonlySet<string>
}

export async function search(
  query: string,
  session: Session | null,
  chatCount: number,
  { topK = 20, excludedSources = new Set() }: SearchOptions = {},
): Promise<SearchResult[]> {
  const threshold = getSimilarityThreshold()
  const queryEmbedding = await embedClient.embed(query)
  let results: SearchResult[]
  if (session && chatCount >= ONLINE_THRESHOLD) {
    const remote = await supabaseSearch(queryEmbedding, topK, excludedSources)
    // Memory nodes are local-only and never reach knowledge_chats, so the Supabase
    // path adds them from the local store. Both use the app's embedding model, so
    // comparing their similarities here is valid.
    const memory = excludedSources.has('memory')
      ? []
      : await localSearch(queryEmbedding, topK, source => source === 'memory')
    results = [...remote, ...memory]
      .sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0))
      .slice(0, topK)
  } else {
    results = await localSearch(queryEmbedding, topK, source => !excludedSources.has(source))
  }
  return results.filter(r => r.similarity !== null && r.similarity >= threshold)
}

export interface SearchWithMemoryOptions extends SearchOptions {
  /** Defaults to getMemoryMcpConfig(); null disables the agent-memory merge. */
  memoryMcp?: MemoryMcpConfig | null
  fetchImpl?: typeof fetch
}

export interface SearchOutcome {
  results: SearchResult[]
  /** agent-memory failed; `results` still holds the knowledge results. */
  memoryMcpError: string | null
}

/**
 * search(), plus agent-memory /api/searchMemories hits merged by rank when
 * agent-memory is configured and memory isn't filtered out. agent-memory scores are
 * in another vector space, so the similarity threshold never applies to them.
 */
export async function searchWithMemory(
  query: string,
  session: Session | null,
  chatCount: number,
  { memoryMcp, fetchImpl = fetch, ...options }: SearchWithMemoryOptions = {},
): Promise<SearchOutcome> {
  const config = memoryMcp === undefined ? getMemoryMcpConfig() : memoryMcp
  if (!config || options.excludedSources?.has('memory')) {
    return { results: await search(query, session, chatCount, options), memoryMcpError: null }
  }

  const [primary, hits] = await Promise.all([
    search(query, session, chatCount, options),
    searchMemories(config, query, MEMORY_SEARCH_LIMIT, fetchImpl).then(
      found => ({ found, error: null }),
      (err: unknown) => ({ found: [], error: err instanceof Error ? err.message : 'agent-memory search failed' }),
    ),
  ])
  if (hits.error !== null) return { results: primary, memoryMcpError: hits.error }

  const localNodes = await db.getChatsById(hits.found.map(hit => memoryNodeId(hit.key)))
  const localNodeIds = new Set(localNodes.map(node => node.id))
  return {
    results: mergeByRank(primary, hits.found, localNodeIds, { limit: (options.topK ?? 20) + MEMORY_SEARCH_LIMIT }),
    memoryMcpError: null,
  }
}
