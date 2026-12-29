import { memoryNodeId, type MemorySearchHit } from '../ingest/memory-source'
import type { SearchResult } from '../types'

// Reciprocal-rank fusion constant. 60 is the value from Cormack et al. (2009)
// and the common default; it keeps the top of each list from dominating.
export const RRF_K = 60

interface Entry {
  result: SearchResult
  score: number
  primaryRank: number
  memoryRank: number
}

/**
 * Merge knowledge search results with agent-memory /api/searchMemories hits by
 * rank (reciprocal-rank fusion), never by similarity: knowledge scores are
 * nomic-embed-text, agent-memory's are bge, and the two are not comparable.
 *
 * A agent-memory hit and a local memory node are the same entry when the hit's
 * key maps to the node id (`memory:<key>`). They collapse into one result whose
 * fused score sums both ranks, keeping the local (comparable) similarity.
 *
 * Ties keep knowledge results first, so equal depth interleaves as
 * knowledge , memory , knowledge , memory , …
 */
export function mergeByRank(
  primary: SearchResult[],
  memoryHits: MemorySearchHit[],
  localNodeIds: ReadonlySet<string>,
  { k = RRF_K, limit = Infinity }: { k?: number; limit?: number } = {},
): SearchResult[] {
  if (memoryHits.length === 0) return primary.slice(0, limit)

  const entries = new Map<string, Entry>()
  primary.forEach((result, index) => {
    entries.set(result.id, { result, score: 1 / (k + index + 1), primaryRank: index, memoryRank: Infinity })
  })

  let memoryRank = 0
  for (const hit of memoryHits) {
    const id = memoryNodeId(hit.key)
    const existing = entries.get(id)
    if (existing && existing.memoryRank !== Infinity) continue // duplicate key within agent-memory's own list
    const score = 1 / (k + memoryRank + 1)
    if (existing) {
      existing.score += score
      existing.memoryRank = memoryRank
      existing.result = { ...existing.result, viaMemoryMcp: true, remoteOnly: false }
    } else {
      entries.set(id, {
        result: {
          id,
          title: hit.key,
          date: hit.updated_at.slice(0, 10),
          source: 'memory',
          similarity: null,
          viaMemoryMcp: true,
          remoteOnly: !localNodeIds.has(id),
          snippet: hit.content.slice(0, 200),
        },
        score,
        primaryRank: Infinity,
        memoryRank,
      })
    }
    memoryRank++
  }

  return [...entries.values()]
    .sort((a, b) => b.score - a.score || a.primaryRank - b.primaryRank || a.memoryRank - b.memoryRank)
    .slice(0, limit)
    .map(entry => entry.result)
}
