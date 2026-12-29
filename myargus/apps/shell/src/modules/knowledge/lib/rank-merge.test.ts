// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mergeByRank } from './rank-merge'
import type { MemorySearchHit } from '../ingest/memory-source'
import type { SearchResult } from '../types'

function chat(id: string, similarity: number, source = 'claude'): SearchResult {
  return { id, title: id, date: '2026-10-01', source, similarity }
}

function hit(key: string, similarity: number): MemorySearchHit {
  return {
    id: `uuid-${key}`,
    key,
    content: `content of ${key}`,
    tags: [],
    type: 'fact',
    created_at: '2026-09-30T00:00:00Z',
    updated_at: '2026-10-02T00:00:00Z',
    similarity,
  }
}

describe('mergeByRank', () => {
  it('returns the primary list untouched when agent-memory has no hits', () => {
    const primary = [chat('a', 0.9), chat('b', 0.8)]
    expect(mergeByRank(primary, [], new Set())).toEqual(primary)
  })

  it('interleaves by rank, never by raw similarity', () => {
    // agent-memory's bge scores (0.99, 0.98) would sort above every chat if compared
    // directly with the nomic scores; rank fusion must interleave instead.
    const primary = [chat('a', 0.62), chat('b', 0.61), chat('c', 0.6)]
    const merged = mergeByRank(primary, [hit('m1', 0.99), hit('m2', 0.98)], new Set())
    expect(merged.map(r => r.id)).toEqual(['a', 'memory:m1', 'b', 'memory:m2', 'c'])
  })

  it('ranks by position even when agent-memory scores are lower than the chat scores', () => {
    const primary = [chat('a', 0.9), chat('b', 0.85)]
    const merged = mergeByRank(primary, [hit('m1', 0.1)], new Set())
    expect(merged.map(r => r.id)).toEqual(['a', 'memory:m1', 'b'])
  })

  it('dedupes a agent-memory hit against the local memory node with the same key and boosts it', () => {
    const local = chat('memory:m2', 0.55, 'memory')
    const primary = [chat('a', 0.7), chat('b', 0.65), local]
    const merged = mergeByRank(primary, [hit('m2', 0.9)], new Set(['memory:m2']))

    expect(merged.filter(r => r.id === 'memory:m2')).toHaveLength(1)
    // In both lists, so its fused score beats single-list items at the same depth.
    expect(merged.map(r => r.id)).toEqual(['memory:m2', 'a', 'b'])
    const fused = merged[0]
    expect(fused.similarity).toBe(0.55) // keeps the comparable local score
    expect(fused.viaMemoryMcp).toBe(true)
    expect(fused.remoteOnly).toBeFalsy()
  })

  it('marks agent-memory-only hits: no comparable similarity, snippet, and whether a local node exists', () => {
    const merged = mergeByRank([], [hit('cached', 0.8), hit('remote', 0.7)], new Set(['memory:cached']))
    expect(merged).toEqual([
      expect.objectContaining({ id: 'memory:cached', source: 'memory', similarity: null, viaMemoryMcp: true, remoteOnly: false }),
      expect.objectContaining({ id: 'memory:remote', source: 'memory', similarity: null, viaMemoryMcp: true, remoteOnly: true, snippet: 'content of remote' }),
    ])
    expect(merged[0].date).toBe('2026-10-02')
  })

  it('collapses duplicate keys within the agent-memory list itself', () => {
    const merged = mergeByRank([], [hit('dup', 0.9), hit('dup', 0.8)], new Set())
    expect(merged.map(r => r.id)).toEqual(['memory:dup'])
  })

  it('respects the limit', () => {
    const primary = [chat('a', 0.9), chat('b', 0.8), chat('c', 0.7)]
    expect(mergeByRank(primary, [hit('m1', 0.5)], new Set(), { limit: 2 }).map(r => r.id)).toEqual(['a', 'memory:m1'])
  })
})
