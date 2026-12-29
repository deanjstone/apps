import { PGlite } from '@electric-sql/pglite'
import { KNOWLEDGE_DATA_DIR, SCHEMA } from '../lib/db-schema'

let db: PGlite | null = null

async function init() {
  db = new PGlite(KNOWLEDGE_DATA_DIR)
  await db.exec(SCHEMA)
  self.postMessage({ type: 'ready' })
}

interface QueryMsg { type: 'query'; id: string; sql: string; params?: unknown[] }
interface ExecMsg  { type: 'exec';  id: string; sql: string }
type InboundMsg = { type: 'init' } | QueryMsg | ExecMsg

self.addEventListener('message', async (event: MessageEvent<InboundMsg>) => {
  const msg = event.data

  if (msg.type === 'init') {
    try {
      await init()
    } catch (err) {
      self.postMessage({ type: 'error', id: 'init', error: String(err) })
    }
    return
  }

  if (!db) {
    self.postMessage({ type: 'error', id: (msg as QueryMsg).id, error: 'DB not initialized' })
    return
  }

  if (msg.type === 'query') {
    try {
      const result = await db.query(msg.sql, msg.params)
      self.postMessage({ type: 'result', id: msg.id, rows: result.rows })
    } catch (err) {
      self.postMessage({ type: 'error', id: msg.id, error: String(err) })
    }
  } else if (msg.type === 'exec') {
    try {
      await db.exec(msg.sql)
      self.postMessage({ type: 'result', id: msg.id, rows: [] })
    } catch (err) {
      self.postMessage({ type: 'error', id: msg.id, error: String(err) })
    }
  }
})
