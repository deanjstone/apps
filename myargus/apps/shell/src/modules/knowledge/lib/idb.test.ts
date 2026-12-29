// @vitest-environment node
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllIDB,
  clearClusters,
  getChatEntities,
  getChatEntityIds,
  getClusters,
  getEntities,
  getEntitiesByIds,
  getGraphEdges,
  getGraphEdgesForChat,
  putChatEntities,
  putClusters,
  putEntities,
  putGraphEdges,
} from './idb'
import type { Cluster, Entity, GraphEdge } from '../types'

const edge = (fromId: string, toId: string): GraphEdge => ({ fromId, toId, edgeType: 'similar', weight: 0.9 })
const entity = (id: string, label: string): Entity => ({ id, label, type: 'TECH', aliases: [] })
const cluster = (id: string, chatIds: string[]): Cluster => ({ id, label: id, chatIds })

// idb.ts caches one connection per module, so every test shares the global fake
// database and starts from empty stores.
beforeEach(async () => {
  await clearAllIDB()
})

describe('graph edges', () => {
  it('stores edges per chat and flattens them on read', async () => {
    await putGraphEdges('c1', [edge('c1', 'c2'), edge('c1', 'c3')])
    await putGraphEdges('c2', [edge('c2', 'c3')])

    expect(await getGraphEdges()).toEqual([edge('c1', 'c2'), edge('c1', 'c3'), edge('c2', 'c3')])
    expect(await getGraphEdgesForChat('c2')).toEqual([edge('c2', 'c3')])
  })

  it('replaces a chat\'s edges on a second put and returns [] for an unknown chat', async () => {
    await putGraphEdges('c1', [edge('c1', 'c2')])
    await putGraphEdges('c1', [edge('c1', 'c9')])

    expect(await getGraphEdges()).toEqual([edge('c1', 'c9')])
    expect(await getGraphEdgesForChat('missing')).toEqual([])
  })
})

describe('clusters', () => {
  it('puts, reads and clears clusters', async () => {
    await putClusters([cluster('k1', ['a']), cluster('k2', ['b', 'c'])])
    expect(await getClusters()).toEqual([cluster('k1', ['a']), cluster('k2', ['b', 'c'])])

    await clearClusters()
    expect(await getClusters()).toEqual([])
  })

  it('treats an empty put as a no-op', async () => {
    await putClusters([cluster('k1', ['a'])])
    await putClusters([])
    expect(await getClusters()).toEqual([cluster('k1', ['a'])])
  })
})

describe('entities', () => {
  it('puts entities, upserting by id, and looks them up by id', async () => {
    await putEntities([entity('e1', 'React'), entity('e2', 'Vite')])
    await putEntities([entity('e1', 'React 19'), entity('e3', 'Supabase')])
    await putEntities([])

    expect(await getEntities()).toEqual([entity('e1', 'React 19'), entity('e2', 'Vite'), entity('e3', 'Supabase')])
    expect(await getEntitiesByIds(['e3', 'e1', 'nope'])).toEqual([entity('e1', 'React 19'), entity('e3', 'Supabase')])
    expect(await getEntitiesByIds([])).toEqual([])
  })

  it('stores entity ids per chat', async () => {
    await putChatEntities('c1', ['e1', 'e2'])
    await putChatEntities('c2', ['e2'])

    expect(await getChatEntities()).toEqual([
      { chatId: 'c1', entityIds: ['e1', 'e2'] },
      { chatId: 'c2', entityIds: ['e2'] },
    ])
    expect(await getChatEntityIds('c1')).toEqual(['e1', 'e2'])
    expect(await getChatEntityIds('missing')).toEqual([])
  })
})

it('clearAllIDB empties all four stores', async () => {
  await putGraphEdges('c1', [edge('c1', 'c2')])
  await putClusters([cluster('k1', ['c1'])])
  await putEntities([entity('e1', 'React')])
  await putChatEntities('c1', ['e1'])

  await clearAllIDB()

  expect(await getGraphEdges()).toEqual([])
  expect(await getClusters()).toEqual([])
  expect(await getEntities()).toEqual([])
  expect(await getChatEntities()).toEqual([])
})

describe('opening the database', () => {
  // These need a fresh idb.ts module (its connection is cached) and a fresh factory.
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('upgrades a version 1 database, keeping its edges and adding the entity stores', async () => {
    const factory = new IDBFactory()
    await new Promise<void>((resolve, reject) => {
      const req = factory.open('ai-knowledge-graph', 1)
      req.onupgradeneeded = () => {
        const db = req.result
        db.createObjectStore('graph_edges', { keyPath: 'key' }).put({ key: 'old', edges: [edge('old', 'c1')] })
        db.createObjectStore('clusters', { keyPath: 'id' })
      }
      req.onsuccess = () => { req.result.close(); resolve() }
      req.onerror = () => reject(req.error)
    })
    vi.stubGlobal('indexedDB', factory)
    vi.resetModules()
    const fresh = await import('./idb')

    expect(await fresh.getGraphEdges()).toEqual([edge('old', 'c1')])
    await fresh.putEntities([entity('e1', 'React')])
    expect(await fresh.getEntities()).toEqual([entity('e1', 'React')])
  })

  it('rejects every call when the database cannot be opened', async () => {
    const failure = new DOMException('blocked by policy', 'SecurityError')
    vi.stubGlobal('indexedDB', {
      open: () => {
        const req = {} as IDBOpenDBRequest & { error: DOMException }
        Object.assign(req, { error: failure })
        queueMicrotask(() => req.onerror?.(new Event('error')))
        return req
      },
    })
    vi.resetModules()
    const fresh = await import('./idb')

    await expect(fresh.getClusters()).rejects.toBe(failure)
    // The failed open is cached, so later calls reject the same way.
    await expect(fresh.getEntities()).rejects.toBe(failure)
  })
})
