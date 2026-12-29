// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '@supabase/supabase-js'
import type { ChatNode } from '../types'

// search.ts talks to the embed worker, the PGlite worker and Supabase. All three
// are replaced here; the query always embeds to [1, 0, 0].
const fixtures: Array<{ id: string; source: string; embedding: number[] }> = [
  { id: 'claude:a', source: 'claude', embedding: [1, 0, 0] },
  { id: 'memory:m1', source: 'memory', embedding: [0.9, 0.1, 0] },
  { id: 'chatgpt:b', source: 'chatgpt', embedding: [0.8, 0.6, 0] },
  { id: 'claude:low', source: 'claude', embedding: [0, 1, 0] },
]

function node(id: string, source: string): ChatNode {
  return { id, title: `title ${id}`, date: '2026-10-01', source, summary: '', tags: [] }
}

const rpc = vi.fn()

vi.mock('./embed-client', () => ({ embedClient: { embed: vi.fn(async () => [1, 0, 0]) } }))
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))
vi.mock('./db-client', () => ({
  db: {
    getAllEmbeddings: vi.fn(async () => fixtures),
    getChatsById: vi.fn(async (ids: string[]) =>
      fixtures.filter(f => ids.includes(f.id)).map(f => node(f.id, f.source)),
    ),
  },
}))
vi.mock('./settings', () => ({
  getSimilarityThreshold: () => 0.5,
  getMemoryMcpConfig: vi.fn(() => null),
}))

const { search, searchWithMemory, invalidateEmbeddingCache, ONLINE_THRESHOLD } = await import('./search')
const settings = await import('./settings')

const session = { user: { id: 'user-1' } } as Session
const config = { baseUrl: 'https://memory.example.test', token: 'test-token' }

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function memoryHit(key: string, similarity: number) {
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

beforeEach(() => {
  invalidateEmbeddingCache()
  rpc.mockReset()
  vi.mocked(settings.getMemoryMcpConfig).mockReturnValue(null)
})

describe('search — local path', () => {
  it('returns all sources above the threshold when nothing is excluded', async () => {
    const results = await search('q', session, 10)
    expect(results.map(r => r.id)).toEqual(['claude:a', 'memory:m1', 'chatgpt:b'])
  })

  it('excludes local memory nodes when memory is filtered out', async () => {
    const results = await search('q', session, 10, { excludedSources: new Set(['memory']) })
    expect(results.map(r => r.id)).toEqual(['claude:a', 'chatgpt:b'])
  })

  it('filters before taking top-K, so an excluded source does not eat result slots', async () => {
    const results = await search('q', session, 10, { topK: 2, excludedSources: new Set(['memory']) })
    expect(results.map(r => r.id)).toEqual(['claude:a', 'chatgpt:b'])
  })

  it('filters any source', async () => {
    const results = await search('q', session, 10, { excludedSources: new Set(['claude']) })
    expect(results.map(r => r.id)).toEqual(['memory:m1', 'chatgpt:b'])
  })
})

describe('search — Supabase path', () => {
  beforeEach(() => {
    rpc.mockResolvedValue({
      data: [
        { id: 'claude:x', title: 'x', date: '2026-10-01', source: 'claude', similarity: 0.9 },
        { id: 'chatgpt:y', title: 'y', date: '2026-10-01', source: 'chatgpt', similarity: 0.7 },
      ],
      error: null,
    })
  })

  it('adds local-only memory nodes (same nomic space) because knowledge_chats never holds them', async () => {
    const results = await search('q', session, ONLINE_THRESHOLD)
    expect(results.map(r => r.id)).toEqual(['memory:m1', 'claude:x', 'chatgpt:y'])
    // Only memory comes from the local store on this path, not local chats.
    expect(results.some(r => r.id === 'claude:a')).toBe(false)
  })

  it('drops memory nodes when memory is filtered out', async () => {
    const results = await search('q', session, ONLINE_THRESHOLD, { excludedSources: new Set(['memory']) })
    expect(results.map(r => r.id)).toEqual(['claude:x', 'chatgpt:y'])
  })

  it('calls match_knowledge_chats with only the arguments the function declares', async () => {
    // PostgREST resolves an RPC by its named arguments, so an extra key (the
    // function filters on auth.uid(), it has no user_id) fails the lookup.
    await search('q', session, ONLINE_THRESHOLD, { topK: 7 })
    expect(rpc).toHaveBeenCalledWith('match_knowledge_chats', {
      query_embedding: [1, 0, 0],
      match_threshold: 0.5,
      match_count: 7,
    })
  })

  it("passes the owner's similarity setting as match_threshold so the 0.78 server default never applies", async () => {
    await search('q', session, ONLINE_THRESHOLD)
    expect(rpc.mock.calls[0][1].match_threshold).toBe(0.5)
  })

  it('filters Supabase rows by source and over-fetches to keep top-K full', async () => {
    const results = await search('q', session, ONLINE_THRESHOLD, { topK: 5, excludedSources: new Set(['chatgpt']) })
    expect(results.map(r => r.id)).toEqual(['memory:m1', 'claude:x'])
    expect(rpc.mock.calls[0][1].match_count).toBeGreaterThan(5)
  })
})

describe('searchWithMemory', () => {
  it('skips agent-memory entirely when it is not configured', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const outcome = await searchWithMemory('q', session, 10, { fetchImpl })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(outcome.memoryMcpError).toBeNull()
    expect(outcome.results.map(r => r.id)).toEqual(['claude:a', 'memory:m1', 'chatgpt:b'])
  })

  it('rank-merges agent-memory hits, dedupes by key, and ignores the similarity threshold for them', async () => {
    vi.mocked(settings.getMemoryMcpConfig).mockReturnValue(config)
    // 0.1 is far below the 0.5 nomic threshold; it must still appear.
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse([memoryHit('remote_only', 0.1), memoryHit('m1', 0.05)]))
    const outcome = await searchWithMemory('q', session, 10, { fetchImpl })

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(String(fetchImpl.mock.calls[0][0])).toBe('https://memory.example.test/api/searchMemories')
    const ids = outcome.results.map(r => r.id)
    expect(ids.filter(id => id === 'memory:m1')).toHaveLength(1)
    expect(ids).toContain('memory:remote_only')
    expect(outcome.results.find(r => r.id === 'memory:remote_only')).toMatchObject({ remoteOnly: true, similarity: null })
    expect(outcome.results.find(r => r.id === 'memory:m1')).toMatchObject({ viaMemoryMcp: true, remoteOnly: false })
  })

  it('does not call agent-memory when memory is filtered out, even if configured', async () => {
    vi.mocked(settings.getMemoryMcpConfig).mockReturnValue(config)
    const fetchImpl = vi.fn<typeof fetch>()
    const outcome = await searchWithMemory('q', session, 10, { fetchImpl, excludedSources: new Set(['memory']) })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(outcome.results.map(r => r.id)).toEqual(['claude:a', 'chatgpt:b'])
  })

  it('keeps the knowledge results and reports the error when agent-memory fails', async () => {
    vi.mocked(settings.getMemoryMcpConfig).mockReturnValue(config)
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({ error: 'Unauthorized' }, 401))
    const outcome = await searchWithMemory('q', session, 10, { fetchImpl })
    expect(outcome.results.map(r => r.id)).toEqual(['claude:a', 'memory:m1', 'chatgpt:b'])
    expect(outcome.memoryMcpError).toMatch(/401/)
  })
})
