// @vitest-environment node
import 'fake-indexeddb/auto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, describe, expect, it } from 'vitest'
import { KNOWLEDGE_DATA_DIR, SCHEMA } from './lib/db-schema'
import { DBStore } from './lib/db-store'
import { DB_NAME, DB_VERSION, getEntities, getGraphEdges } from './lib/idb'
import type { ChatNode } from './types'

// issue: knowledge was its own app at example.invalid/knowledge/ and is now a module of the shell
// on the same origin. A profile that indexed chats before the merge keeps its local data only if
// the module opens the same stores under the same names and does not reshape them. The browser keys
// OPFS and IndexedDB by origin, which did not change; these tests pin the names and prove the
// module's own code reads what the standalone app wrote.

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe('the names the standalone app stored its index under', () => {
  it('keeps the PGlite OPFS data directory', () => {
    expect(KNOWLEDGE_DATA_DIR).toBe('opfs-ahp://ai-knowledge')
  })

  it('keeps the IndexedDB database name and version of the graph stores', () => {
    expect([DB_NAME, DB_VERSION]).toEqual(['ai-knowledge-graph', 2])
  })
})

const chat: ChatNode = {
  id: 'claude:2026-10-01:hello',
  title: 'Hello',
  date: '2026-10-01',
  source: 'claude',
  summary: 'indexed before the merge',
  tags: ['local'],
  embedding: [1, 0, 0],
}

describe('a profile with local PGlite data from before the merge', () => {
  it('still reads its chats after the module runs its start-up schema over the same data directory', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'knowledge-pglite-'))
    dirs.push(dataDir)

    // The standalone app's session: the schema, then an indexed chat.
    const before = new PGlite(dataDir)
    await before.exec(SCHEMA)
    const beforeStore = new DBStore({
      query: async <T>(sql: string, params?: unknown[]) => (await before.query<T>(sql, params)).rows,
      exec: async (sql: string) => { await before.exec(sql) },
    })
    await beforeStore.upsertChat(chat)
    await before.close()

    // The module's session: db.worker opens the directory and runs SCHEMA again, as it does on every start.
    const after = new PGlite(dataDir)
    await after.exec(SCHEMA)
    const afterStore = new DBStore({
      query: async <T>(sql: string, params?: unknown[]) => (await after.query<T>(sql, params)).rows,
      exec: async (sql: string) => { await after.exec(sql) },
    })
    expect(await afterStore.getChatCount()).toBe(1)
    expect(await afterStore.getChatById(chat.id)).toMatchObject({ id: chat.id, title: 'Hello', summary: 'indexed before the merge' })
    await after.close()
  })
})

// The graph stores as the standalone app's own idb.ts created them (version 2), written with the raw API.
function seedLegacyGraphStores(): Promise<void> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 2)
    open.onupgradeneeded = () => {
      const db = open.result
      db.createObjectStore('graph_edges', { keyPath: 'key' })
      db.createObjectStore('clusters', { keyPath: 'id' })
      db.createObjectStore('entities', { keyPath: 'id' })
      db.createObjectStore('chat_entities', { keyPath: 'chatId' })
    }
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction(['graph_edges', 'entities'], 'readwrite')
      tx.objectStore('graph_edges').put({ key: 'c1', edges: [{ fromId: 'c1', toId: 'c2', edgeType: 'similar', weight: 0.9 }] })
      tx.objectStore('entities').put({ id: 'TECH:pglite', label: 'PGlite', type: 'TECH', aliases: [] })
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    }
  })
}

describe('a profile with local IndexedDB graph data from before the merge', () => {
  it('still reads its edges and entities through the module', async () => {
    await seedLegacyGraphStores()

    expect(await getGraphEdges()).toEqual([{ fromId: 'c1', toId: 'c2', edgeType: 'similar', weight: 0.9 }])
    expect(await getEntities()).toEqual([{ id: 'TECH:pglite', label: 'PGlite', type: 'TECH', aliases: [] }])
  })
})
