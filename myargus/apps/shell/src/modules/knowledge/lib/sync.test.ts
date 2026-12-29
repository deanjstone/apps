// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Session } from '@supabase/supabase-js'
import type { PGlite } from '@electric-sql/pglite'
import type { ChatNode, Cluster, GraphEdge } from '../types'
import type { DBStore } from './db-store'
import { createTestStore, resetTestStore } from '../test/pglite-store'

// Characterization tests for the sync queue: push to Supabase, then
// pull. The local store is real (PGlite); Supabase and IndexedDB are fakes.
// With remote.serverNow set, the Supabase fake keeps pushed rows and stamps
// updated_at from that server clock, as the touch_updated_at trigger does.
// An error keyed `<table> on <onConflict>` fails only upserts with that target.

type Call = { table: string; op: 'upsert' | 'select'; rows?: unknown[]; onConflict?: string; filters: string[] }

const remote = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; op: 'upsert' | 'select'; rows?: unknown[]; onConflict?: string; filters: string[] }>,
  data: {} as Record<string, unknown[]>,
  errors: {} as Record<string, { message: string; code?: string }>,
  serverNow: null as string | null,
}))

const local = vi.hoisted(() => ({
  store: null as DBStore | null,
  edges: [] as GraphEdge[],
  clusters: [] as Cluster[],
  putEdges: new Map<string, GraphEdge[]>(),
  putClusters: [] as Cluster[][],
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      upsert: async (rows: unknown[], options: { onConflict: string }) => {
        remote.calls.push({ table, op: 'upsert', rows, onConflict: options.onConflict, filters: [] })
        const error = remote.errors[`${table} on ${options.onConflict}`] ?? remote.errors[table] ?? null
        if (!error && remote.serverNow && table === 'knowledge_chats') {
          const stored = (remote.data[table] ?? []) as Array<{ id: string; updated_at?: string }>
          for (const row of rows as Array<{ id: string }>) {
            const kept = stored.filter((existing) => existing.id !== row.id)
            stored.length = 0
            stored.push(...kept, { ...row, updated_at: remote.serverNow })
          }
          remote.data[table] = stored
        }
        return { error }
      },
      select: () => {
        const call: Call = { table, op: 'select', filters: [] }
        remote.calls.push(call)
        const predicates: Array<(row: Record<string, unknown>) => boolean> = []
        const query = {
          eq: (column: string, value: string) => { call.filters.push(`${column}=${value}`); return query },
          gt: (column: string, value: string) => {
            call.filters.push(`${column}>${value}`)
            predicates.push((row) => row[column] === undefined || Date.parse(row[column] as string) > Date.parse(value))
            return query
          },
          then: (resolve: (result: unknown) => void) => {
            const rows = (remote.data[table] ?? []) as Array<Record<string, unknown>>
            resolve({ data: rows.filter((row) => predicates.every((matches) => matches(row))), error: remote.errors[table] ?? null })
          },
        }
        return query
      },
    }),
  },
}))

vi.mock('./db-client', () => ({
  get db() {
    return local.store
  },
}))

vi.mock('./idb', () => ({
  getGraphEdges: async () => local.edges,
  getClusters: async () => local.clusters,
  putGraphEdges: async (chatId: string, edges: GraphEdge[]) => { local.putEdges.set(chatId, edges) },
  putClusters: async (clusters: Cluster[]) => { local.putClusters.push(clusters) },
}))

const { flushSyncQueue, getLastSync, pullFromSupabase, sync } = await import('./sync')

const SESSION = { user: { id: 'user-1' } } as Session

function chat(id: string, source = 'claude'): ChatNode {
  return { id, title: id, date: '2026-10-01', source, summary: 's', tags: ['t'], embedding: [1, 0] }
}

const upserts = (table: string) => remote.calls.filter((c) => c.table === table && c.op === 'upsert')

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

beforeEach(async () => {
  await resetTestStore(pg)
  local.store = store
  local.edges = []
  local.clusters = []
  local.putEdges.clear()
  local.putClusters = []
  remote.calls = []
  remote.data = {}
  remote.errors = {}
  remote.serverNow = null
  vi.useRealTimers()
  useStorage(new Map<string, string>())
})

function useStorage(storage: Map<string, string>) {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value) },
  })
}

describe('flushSyncQueue', () => {
  it('does nothing when the queue is empty', async () => {
    await flushSyncQueue(SESSION)
    expect(remote.calls).toEqual([])
  })

  it('pushes queued chats as the signed-in user and empties the queue', async () => {
    await local.store!.upsertChat(chat('claude:a'))
    await local.store!.upsertChat({ ...chat('claude:b'), date: '' })

    await flushSyncQueue(SESSION)

    const [push] = upserts('knowledge_chats')
    expect(push.onConflict).toBe('user_id,id')
    expect(push.rows).toEqual([
      { id: 'claude:a', title: 'claude:a', date: '2026-10-01', source: 'claude', summary: 's', tags: ['t'], embedding: [1, 0], user_id: 'user-1' },
      { id: 'claude:b', title: 'claude:b', date: null, source: 'claude', summary: 's', tags: ['t'], embedding: [1, 0], user_id: 'user-1' },
    ])
    expect(await local.store!.getSyncQueue()).toEqual([])
  })

  it('keeps the queue when the chat push fails, so the next sync retries', async () => {
    await local.store!.upsertChat(chat('claude:a'))
    remote.errors.knowledge_chats = { message: 'new row violates row-level security policy' }

    await expect(flushSyncQueue(SESSION)).rejects.toThrow('Push error: new row violates row-level security policy')

    expect(await local.store!.getSyncQueue()).toHaveLength(1)
    expect(upserts('knowledge_graph_edges')).toEqual([])
  })

  it('never pushes memory nodes, or edges and cluster members that point at them', async () => {
    await local.store!.upsertChat(chat('claude:a'))
    await local.store!.upsertChatRaw(chat('memory:fact', 'memory'))
    // A memory payload queued before DBStore stopped enqueueing them.
    await pg.query(
      `INSERT INTO sync_queue (table_name, record_id, operation, payload, created_at) VALUES ('chats', 'memory:fact', 'upsert', $1, now())`,
      [JSON.stringify(chat('memory:fact', 'memory'))],
    )
    local.edges = [
      { fromId: 'claude:a', toId: 'claude:b', edgeType: 'similar', weight: 0.9 },
      { fromId: 'claude:a', toId: 'memory:fact', edgeType: 'similar', weight: 0.8 },
    ]
    local.clusters = [
      { id: 'c1', label: 'Mixed', chatIds: ['claude:a', 'memory:fact'] },
      { id: 'c2', label: 'Memory only', chatIds: ['memory:fact'] },
    ]

    await flushSyncQueue(SESSION)

    expect(upserts('knowledge_chats')[0].rows).toEqual([expect.objectContaining({ id: 'claude:a' })])
    expect(upserts('knowledge_graph_edges')[0]).toMatchObject({
      onConflict: 'user_id,from_id,to_id,edge_type',
      rows: [{ from_id: 'claude:a', to_id: 'claude:b', edge_type: 'similar', weight: 0.9, user_id: 'user-1' }],
    })
    expect(upserts('knowledge_clusters')[0]).toMatchObject({
      onConflict: 'user_id,id',
      rows: [{ id: 'c1', label: 'Mixed', chat_ids: ['claude:a'], user_id: 'user-1' }],
    })
    expect(await local.store!.getSyncQueue()).toEqual([])
  })

  it('falls back to the global keys while the per-user key migration is unapplied', async () => {
    await local.store!.upsertChat(chat('claude:a'))
    local.edges = [{ fromId: 'claude:a', toId: 'claude:b', edgeType: 'similar', weight: 0.9 }]
    local.clusters = [{ id: 'c1', label: 'One', chatIds: ['claude:a'] }]
    const noKey = { code: '42P10', message: 'there is no unique or exclusion constraint matching the ON CONFLICT specification' }
    remote.errors['knowledge_chats on user_id,id'] = noKey
    remote.errors['knowledge_graph_edges on user_id,from_id,to_id,edge_type'] = noKey
    remote.errors['knowledge_clusters on user_id,id'] = noKey

    await flushSyncQueue(SESSION)

    expect(upserts('knowledge_chats').map((c) => c.onConflict)).toEqual(['user_id,id', 'id'])
    expect(upserts('knowledge_graph_edges').map((c) => c.onConflict)).toEqual(['user_id,from_id,to_id,edge_type', 'from_id,to_id,edge_type'])
    expect(upserts('knowledge_clusters').map((c) => c.onConflict)).toEqual(['user_id,id', 'id'])
    expect(await local.store!.getSyncQueue()).toEqual([])
  })

  it('does not retry on the global keys for any other error', async () => {
    await local.store!.upsertChat(chat('claude:a'))
    remote.errors.knowledge_chats = { code: '42501', message: 'new row violates row-level security policy' }

    await expect(flushSyncQueue(SESSION)).rejects.toThrow('Push error: new row violates row-level security policy')

    expect(upserts('knowledge_chats')).toHaveLength(1)
  })

  it('reports an edge push failure after the chats are already pushed', async () => {
    await local.store!.upsertChat(chat('claude:a'))
    local.edges = [{ fromId: 'claude:a', toId: 'claude:b', edgeType: 'similar', weight: 0.9 }]
    remote.errors.knowledge_graph_edges = { message: 'timeout' }

    await expect(flushSyncQueue(SESSION)).rejects.toThrow('Push edges error: timeout')

    expect(upserts('knowledge_chats')).toHaveLength(1)
    expect(await local.store!.getSyncQueue()).toEqual([])
  })
})

describe('pullFromSupabase', () => {
  it('pulls only the user’s rows, all of them on the first sync', async () => {
    remote.data.knowledge_chats = [
      { id: 'claude:remote', title: 'Remote', date: null, source: null, summary: null, tags: null, embedding: '[0.5,0.5]' },
    ]
    remote.data.knowledge_graph_edges = [
      { from_id: 'claude:remote', to_id: 'claude:x', edge_type: 'similar', weight: 0.7 },
      { from_id: 'claude:remote', to_id: 'claude:y', edge_type: 'theme', weight: 0.4 },
    ]
    remote.data.knowledge_clusters = [{ id: 'c1', label: null, chat_ids: null }]

    await pullFromSupabase(SESSION)

    const selects = remote.calls.filter((c) => c.op === 'select')
    expect(selects.map((c) => [c.table, c.filters])).toEqual([
      ['knowledge_chats', ['user_id=user-1']],
      ['knowledge_graph_edges', ['user_id=user-1']],
      ['knowledge_clusters', ['user_id=user-1']],
    ])
    expect(await local.store!.getChatById('claude:remote')).toMatchObject({
      title: 'Remote',
      date: '',
      source: '',
      summary: '',
      tags: [],
    })
    expect(await local.store!.getAllEmbeddings()).toEqual([{ id: 'claude:remote', source: '', embedding: [0.5, 0.5] }])
    expect(local.putEdges.get('claude:remote')).toHaveLength(2)
    expect(local.putClusters).toEqual([[{ id: 'c1', label: '', chatIds: [] }]])
    expect(getLastSync()).toEqual(expect.any(String))
    // No pulled row carried updated_at, so there is no server watermark yet.
    expect(localStorage.getItem('knowledge_sync_watermark')).toBeNull()
    // Pulled chats are not queued to be pushed straight back.
    expect(await local.store!.getSyncQueue()).toEqual([])
  })

  it('pulls only chats updated since the watermark, less a minute’s overlap', async () => {
    localStorage.setItem('knowledge_sync_watermark', '2026-10-01T00:00:00.000Z')

    await pullFromSupabase(SESSION)

    expect(remote.calls[0].filters).toEqual(['user_id=user-1', 'updated_at>2026-09-30T23:59:00.000Z'])
  })

  it('takes the next watermark from the server’s newest updated_at, not the device clock', async () => {
    // A device clock a day fast would otherwise skip every edit made in that day.
    vi.useFakeTimers({ now: new Date('2026-10-12T09:00:00.000Z'), toFake: ['Date'] })
    remote.data.knowledge_chats = [
      { id: 'claude:a', title: 'A', updated_at: '2026-10-11T08:00:00.123456+00:00' },
      { id: 'claude:b', title: 'B', updated_at: '2026-10-11T08:30:00.5+00:00' },
    ]

    await pullFromSupabase(SESSION)

    expect(localStorage.getItem('knowledge_sync_watermark')).toBe('2026-10-11T08:30:00.500Z')
    expect(getLastSync()).toBe('2026-10-12T09:00:00.000Z')
  })

  it('keeps the watermark when no chat changed', async () => {
    localStorage.setItem('knowledge_sync_watermark', '2026-10-01T00:00:00.000Z')

    await pullFromSupabase(SESSION)

    expect(localStorage.getItem('knowledge_sync_watermark')).toBe('2026-10-01T00:00:00.000Z')
  })

  it('ignores a device-clock last sync time stored before #217, and pulls everything once', async () => {
    localStorage.setItem('knowledge_last_sync', '2099-01-01T00:00:00.000Z')

    await pullFromSupabase(SESSION)

    expect(remote.calls[0].filters).toEqual(['user_id=user-1'])
  })

  it('leaves the last sync time alone when a pull fails', async () => {
    remote.errors.knowledge_clusters = { message: 'offline' }

    await expect(pullFromSupabase(SESSION)).rejects.toThrow('Pull clusters error: offline')

    expect(getLastSync()).toBeNull()
  })
})

describe('sync', () => {
  it('pushes before it pulls', async () => {
    await local.store!.upsertChat(chat('claude:a'))

    await sync(SESSION)

    expect(remote.calls.map((c) => `${c.op} ${c.table}`)).toEqual([
      'upsert knowledge_chats',
      'select knowledge_chats',
      'select knowledge_graph_edges',
      'select knowledge_clusters',
    ])
  })

  // : sign-in, load and reconnect can all ask for a sync at once.
  describe('when asked again while one is running', () => {
    const pullsFor = (userId: string) =>
      remote.calls.filter((c) => c.table === 'knowledge_clusters' && c.filters.includes(`user_id=${userId}`))

    it('shares the running sync for the same user instead of starting another', async () => {
      await local.store!.upsertChat(chat('claude:a'))

      await Promise.all([sync(SESSION), sync(SESSION), sync(SESSION)])

      expect(upserts('knowledge_chats')).toHaveLength(1)
      expect(pullsFor('user-1')).toHaveLength(1)
    })

    it('runs a new sync once the last one has finished', async () => {
      await sync(SESSION)
      await sync(SESSION)

      expect(pullsFor('user-1')).toHaveLength(2)
    })

    it('does not share a sync between different users', async () => {
      const other = { user: { id: 'user-2' } } as Session

      await Promise.all([sync(SESSION), sync(other)])

      expect(pullsFor('user-1')).toHaveLength(1)
      expect(pullsFor('user-2')).toHaveLength(1)
    })

    it('hands every caller the same failure, then retries on the next call', async () => {
      await local.store!.upsertChat(chat('claude:a'))
      remote.errors.knowledge_chats = { message: 'offline' }

      const results = await Promise.allSettled([sync(SESSION), sync(SESSION)])

      expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected'])
      expect(upserts('knowledge_chats')).toHaveLength(1)

      remote.errors = {}
      await sync(SESSION)

      expect(upserts('knowledge_chats')).toHaveLength(2)
    })
  })
})

describe('sync between two devices', () => {
  it('pulls an edit device A re-pushes onto device B, which had already synced', async () => {
    const deviceA = { store: local.store!, storage: new Map<string, string>() }
    // Device B needs a database of its own; it is the one cold start left in the file.
    const second = await createTestStore()
    onTestFinished(() => second.pg.close())
    const deviceB = { store: second.store, storage: new Map<string, string>() }
    const on = async (device: typeof deviceA, clock: string, work: () => Promise<void>) => {
      local.store = device.store
      useStorage(device.storage)
      vi.useFakeTimers({ now: new Date(clock), toFake: ['Date'] })
      await work()
    }

    remote.serverNow = '2026-10-11T08:00:00.000000+00:00'
    await on(deviceA, '2026-10-11T08:00:00.000Z', async () => {
      await deviceA.store.upsertChat({ ...chat('claude:a'), title: 'First draft' })
      await sync(SESSION)
    })
    // Device B's clock runs a day fast.
    await on(deviceB, '2026-10-12T08:01:00.000Z', () => sync(SESSION))
    expect((await deviceB.store.getChatById('claude:a'))?.title).toBe('First draft')

    remote.serverNow = '2026-10-11T08:10:00.000000+00:00'
    await on(deviceA, '2026-10-11T08:10:00.000Z', async () => {
      await deviceA.store.upsertChat({ ...chat('claude:a'), title: 'Edited' })
      await sync(SESSION)
    })
    await on(deviceB, '2026-10-12T08:11:00.000Z', () => sync(SESSION))

    expect((await deviceB.store.getChatById('claude:a'))?.title).toBe('Edited')
  })
})
