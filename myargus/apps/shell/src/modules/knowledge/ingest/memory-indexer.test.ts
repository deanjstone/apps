// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import type { DBStore } from '../lib/db-store'
import { createTestStore, resetTestStore } from '../test/pglite-store'
import { indexMemories, type MemoryIndexDeps } from './memory-indexer'
import type { Memory } from './memory-source'
import type { GraphEdge } from '../types'

function memory(key: string, content: string, overrides: Partial<Memory> = {}): Memory {
  return {
    id: `id-${key}`,
    key,
    content,
    tags: ['t'],
    type: 'fact',
    created_at: '2026-10-01T00:00:00.000Z',
    updated_at: '2026-10-02T00:00:00.000Z',
    ...overrides,
  }
}

// Deterministic stand-in for the nomic worker: texts mentioning "bitwarden"
// point one way, everything else another, so similarity is predictable.
const fakeEmbed = vi.fn(async (text: string) => (/bitwarden/i.test(text) ? [1, 0.05, 0] : [0, 0, 1]))

// One PGlite for the file, emptied before each test: a cold start per test is
// what timed out on the shared runner.
let pg: PGlite
let store: DBStore

beforeAll(async () => {
  ({ pg, store } = await createTestStore())
})

afterAll(async () => {
  await pg.close()
})

async function setup() {
  await resetTestStore(pg)
  const edgesByNode = new Map<string, GraphEdge[]>()
  fakeEmbed.mockClear()
  const deps: MemoryIndexDeps = {
    store,
    embed: fakeEmbed,
    putGraphEdges: async (id, edges) => { edgesByNode.set(id, edges) },
  }
  return { store, deps, edgesByNode }
}

describe('indexMemories', () => {
  it('stores memories as local-only source: memory nodes with a local embedding', async () => {
    const { store, deps } = await setup()
    const result = await indexMemories([memory('fact_bitwarden', 'Bitwarden holds every secret')], deps)

    expect(result).toEqual({ indexed: 1, skipped: 0, removed: 0 })
    const node = await store.getChatById('memory:fact_bitwarden')
    expect(node).toMatchObject({ source: 'memory', metadata: { key: 'fact_bitwarden', type: 'fact' } })
    expect(await store.getAllEmbeddings()).toEqual([{ id: 'memory:fact_bitwarden', source: 'memory', embedding: [1, 0.05, 0] }])
    expect((await store.getChatChunks('memory:fact_bitwarden')).map(c => c.text)).toEqual(['Bitwarden holds every secret'])
    expect(await store.getSyncQueue()).toEqual([])
  })

  it('draws similarity edges from memory nodes to existing chats', async () => {
    const { store, deps, edgesByNode } = await setup()
    await store.upsertChat({ id: 'chat-bw', title: 'BW', date: '2026-10-01', source: 'claude', summary: 's', tags: [], embedding: [1, 0, 0] })
    await store.upsertChat({ id: 'chat-other', title: 'Other', date: '2026-10-01', source: 'claude', summary: 's', tags: [], embedding: [0, 1, 0] })

    await indexMemories([memory('fact_bitwarden', 'Bitwarden holds every secret')], deps)

    const edges = edgesByNode.get('memory:fact_bitwarden') ?? []
    expect(edges.map(e => [e.toId, e.edgeType])).toEqual([['chat-bw', 'similar']])
    expect(edges[0].weight).toBeGreaterThan(0.78)
  })

  it('skips unchanged memories and re-embeds changed ones', async () => {
    const { deps } = await setup()
    const first = memory('fact_bitwarden', 'Bitwarden holds every secret')
    await indexMemories([first], deps)
    fakeEmbed.mockClear()

    expect(await indexMemories([first], deps)).toEqual({ indexed: 0, skipped: 1, removed: 0 })
    expect(fakeEmbed).not.toHaveBeenCalled()

    expect(await indexMemories([{ ...first, content: 'Bitwarden, updated' }], deps)).toMatchObject({ indexed: 1 })
    expect(fakeEmbed).toHaveBeenCalledTimes(1)
  })

  it('removes memory nodes forgotten upstream when the list is complete', async () => {
    const { store, deps, edgesByNode } = await setup()
    await store.upsertChat({ id: 'chat-1', title: 'c', date: '2026-10-01', source: 'claude', summary: 's', tags: [], embedding: [0, 0, 1] })
    await indexMemories([memory('keep', 'a'), memory('gone', 'b')], deps)

    const result = await indexMemories([memory('keep', 'a')], deps)

    expect(result.removed).toBe(1)
    expect(await store.getChatById('memory:gone')).toBeNull()
    expect(await store.getChatChunks('memory:gone')).toEqual([])
    expect(edgesByNode.get('memory:gone')).toEqual([])
    expect(await store.getChatById('chat-1')).not.toBeNull()
  })

  it('does not prune when the list filled a whole page (may be truncated)', async () => {
    const { store, deps } = await setup()
    await indexMemories([memory('older', 'a'), memory('newer', 'b')], deps)

    const result = await indexMemories([memory('newer', 'b')], deps, { listLimit: 1 })

    expect(result.removed).toBe(0)
    expect(await store.getChatById('memory:older')).not.toBeNull()
  })
})
