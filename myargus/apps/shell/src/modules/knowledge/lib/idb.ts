import type { GraphEdge, Cluster, Entity } from '../types'

// The graph, entity and cluster stores of the index. Same origin and same name since knowledge was
// its own app at /knowledge/ (see KNOWLEDGE_DATA_DIR): a profile that already has data opens it.
export const DB_NAME = 'ai-knowledge-graph'
export const DB_VERSION = 2

let _db: IDBDatabase | null = null
let _dbReady: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  if (_db) return Promise.resolve(_db)
  if (_dbReady) return _dbReady
  _dbReady = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = (event) => {
      const db = req.result
      const oldVersion = (event as IDBVersionChangeEvent).oldVersion
      if (oldVersion < 1) {
        db.createObjectStore('graph_edges', { keyPath: 'key' })
        db.createObjectStore('clusters', { keyPath: 'id' })
      }
      if (oldVersion < 2) {
        db.createObjectStore('entities', { keyPath: 'id' })
        db.createObjectStore('chat_entities', { keyPath: 'chatId' })
      }
    }
    req.onsuccess = () => { _db = req.result; resolve(req.result) }
    req.onerror = () => reject(req.error)
  })
  return _dbReady
}

function idbGetAll<T>(db: IDBDatabase, store: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly')
    const req = tx.objectStore(store).getAll()
    req.onsuccess = () => resolve(req.result as T[])
    req.onerror = () => reject(req.error)
  })
}

function idbPut(db: IDBDatabase, store: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    const req = tx.objectStore(store).put(value)
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error)
  })
}

function idbClear(db: IDBDatabase, store: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    const req = tx.objectStore(store).clear()
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error)
  })
}

function idbGet<T>(db: IDBDatabase, store: string, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly')
    const req = tx.objectStore(store).get(key)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => reject(req.error)
  })
}

export async function getGraphEdges(): Promise<GraphEdge[]> {
  const idb = await openDB()
  const records = await idbGetAll<{ key: string; edges: GraphEdge[] }>(idb, 'graph_edges')
  return records.flatMap(r => r.edges)
}

export async function putGraphEdges(chatId: string, edges: GraphEdge[]): Promise<void> {
  const idb = await openDB()
  await idbPut(idb, 'graph_edges', { key: chatId, edges })
}

export async function getClusters(): Promise<Cluster[]> {
  const idb = await openDB()
  return idbGetAll<Cluster>(idb, 'clusters')
}

export async function putClusters(clusters: Cluster[]): Promise<void> {
  if (clusters.length === 0) return
  const idb = await openDB()
  return new Promise((resolve, reject) => {
    const tx = idb.transaction('clusters', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    const store = tx.objectStore('clusters')
    for (const cluster of clusters) store.put(cluster)
  })
}

export async function clearClusters(): Promise<void> {
  const idb = await openDB()
  await idbClear(idb, 'clusters')
}

export async function getEntities(): Promise<Entity[]> {
  const idb = await openDB()
  return idbGetAll<Entity>(idb, 'entities')
}

export async function putEntities(entities: Entity[]): Promise<void> {
  if (entities.length === 0) return
  const idb = await openDB()
  return new Promise((resolve, reject) => {
    const tx = idb.transaction('entities', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    const store = tx.objectStore('entities')
    for (const entity of entities) store.put(entity)
  })
}

export async function getChatEntities(): Promise<Array<{ chatId: string; entityIds: string[] }>> {
  const idb = await openDB()
  return idbGetAll<{ chatId: string; entityIds: string[] }>(idb, 'chat_entities')
}

export async function putChatEntities(chatId: string, entityIds: string[]): Promise<void> {
  const idb = await openDB()
  await idbPut(idb, 'chat_entities', { chatId, entityIds })
}

export async function getGraphEdgesForChat(chatId: string): Promise<GraphEdge[]> {
  const idb = await openDB()
  const record = await idbGet<{ key: string; edges: GraphEdge[] }>(idb, 'graph_edges', chatId)
  return record?.edges ?? []
}

export async function getChatEntityIds(chatId: string): Promise<string[]> {
  const idb = await openDB()
  const record = await idbGet<{ chatId: string; entityIds: string[] }>(idb, 'chat_entities', chatId)
  return record?.entityIds ?? []
}

export async function getEntitiesByIds(ids: string[]): Promise<Entity[]> {
  if (ids.length === 0) return []
  const idb = await openDB()
  const all = await idbGetAll<Entity>(idb, 'entities')
  const set = new Set(ids)
  return all.filter(e => set.has(e.id))
}

export async function clearAllIDB(): Promise<void> {
  const idb = await openDB()
  await Promise.all([
    idbClear(idb, 'graph_edges'),
    idbClear(idb, 'clusters'),
    idbClear(idb, 'entities'),
    idbClear(idb, 'chat_entities'),
  ])
}
