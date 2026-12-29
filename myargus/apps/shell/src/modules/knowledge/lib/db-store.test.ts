// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import type { DBStore } from './db-store'
import { createTestStore, resetTestStore } from '../test/pglite-store'
import type { ChatNode } from '../types'

const chat: ChatNode = {
  id: 'claude:2026-10-01:hello',
  title: 'Hello',
  date: '2026-10-01',
  source: 'claude',
  summary: 'A chat',
  tags: [],
  embedding: [1, 0, 0],
}

const memory: ChatNode = {
  id: 'memory:fact_bitwarden',
  title: 'fact_bitwarden',
  date: '2026-10-06',
  source: 'memory',
  summary: 'Bitwarden is the source of truth',
  tags: ['bitwarden'],
  embedding: [0, 1, 0],
  metadata: { key: 'fact_bitwarden', type: 'fact' },
}

// One PGlite for the file, emptied before each test: a cold start per test is
// what timed out on the shared runner.
let pg: PGlite
let store: DBStore

beforeAll(async () => {
  ({ pg, store } = await createTestStore())
})

beforeEach(async () => {
  await resetTestStore(pg)
})

afterAll(async () => {
  await pg.close()
})

describe('DBStore.upsertChat', () => {
  it('enqueues a sync item for a chat node', async () => {
    await store.upsertChat(chat)
    const queue = await store.getSyncQueue()
    expect(queue.map(q => q.record_id)).toEqual([chat.id])
  })

  it('never enqueues a source: memory node for sync', async () => {
    await store.upsertChat(memory)
    await store.upsertChat({ ...memory, summary: 'updated' })
    expect(await store.getSyncQueue()).toEqual([])
    const stored = await store.getChatById(memory.id)
    expect(stored).toMatchObject({ source: 'memory', summary: 'updated', metadata: memory.metadata })
  })

  it('still stores the memory embedding locally for similarity edges', async () => {
    await store.upsertChat(memory)
    expect(await store.getAllEmbeddings()).toEqual([{ id: memory.id, source: 'memory', embedding: [0, 1, 0] }])
  })
})

describe('DBStore.getSources', () => {
  it('lists each stored source once, so the source filter can offer it', async () => {
    await store.upsertChat(chat)
    await store.upsertChat({ ...chat, id: 'claude:2026-10-02:again' })
    await store.upsertChat(memory)
    expect((await store.getSources()).sort()).toEqual(['claude', 'memory'])
  })
})

describe('DBStore.getChatIdsWithPrefix', () => {
  it('returns the exact id and colon-delimited variants without matching longer slugs', async () => {
    await store.upsertChat({ ...chat, id: 'claude:2026-05-01:garden' })
    await store.upsertChat({ ...chat, id: 'claude:2026-05-01:garden:a1b2c3d4' })
    await store.upsertChat({ ...chat, id: 'claude:2026-05-01:garden:a1b2c3d4:2' })
    await store.upsertChat({ ...chat, id: 'claude:2026-05-01:garden-plan:11111111' })

    expect(await store.getChatIdsWithPrefix('claude:2026-05-01:garden')).toEqual([
      'claude:2026-05-01:garden',
      'claude:2026-05-01:garden:a1b2c3d4',
      'claude:2026-05-01:garden:a1b2c3d4:2',
    ])
  })
})
