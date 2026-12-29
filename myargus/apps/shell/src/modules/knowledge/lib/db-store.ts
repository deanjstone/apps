import type { ChatNode, Chunk } from '../types'

export interface Queryable {
  query<T = unknown>(sql: string, params?: unknown[]): Promise<T[]>
  exec(sql: string): Promise<void>
}

// Sources that live only in this browser's PGlite. They are a cache of another
// system's data (agent-memory for 'memory') and can be re-derived at any time, so
// they never enter sync_queue and never reach knowledge_chats.
const LOCAL_ONLY_SOURCES = new Set(['memory'])

export function isLocalOnlySource(source: string): boolean {
  return LOCAL_ONLY_SOURCES.has(source)
}

type ChatRow = { id: string; title: string; date: string; source: string; summary: string; tags: string; metadata: string | null }

const CHAT_COLUMNS = 'id, title, date, source, summary, tags, metadata'

function rowToChat(r: ChatRow): ChatNode {
  const node: ChatNode = { id: r.id, title: r.title, date: r.date, source: r.source, summary: r.summary, tags: JSON.parse(r.tags ?? '[]') as string[] }
  if (r.metadata) node.metadata = JSON.parse(r.metadata) as Record<string, unknown>
  return node
}

export class DBStore {
  constructor(private readonly db: Queryable) {}

  query<T = unknown>(sql: string, params?: unknown[]): Promise<T[]> {
    return this.db.query<T>(sql, params)
  }

  exec(sql: string): Promise<void> {
    return this.db.exec(sql)
  }

  async upsertChat(chat: ChatNode): Promise<void> {
    await this.upsertChatRaw(chat)
    if (isLocalOnlySource(chat.source)) return
    await this.query(
      `INSERT INTO sync_queue (table_name, record_id, operation, payload, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      ['chats', chat.id, 'upsert', JSON.stringify(chat), new Date().toISOString()]
    )
  }

  async upsertChunks(chunks: Chunk[]): Promise<void> {
    for (const chunk of chunks) {
      await this.query(
        `INSERT INTO chunks (id, chat_id, chunk_index, text, embedding)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET
           text = EXCLUDED.text, embedding = EXCLUDED.embedding`,
        [
          chunk.id, chunk.chatId, chunk.chunkIndex, chunk.text,
          chunk.embedding ? JSON.stringify(chunk.embedding) : null,
        ]
      )
    }
  }

  async checkIndexState(id: string, hash: string): Promise<boolean> {
    const rows = await this.query<{ file_hash: string }>(
      'SELECT file_hash FROM index_state WHERE file_path = $1',
      [id]
    )
    return rows.length > 0 && rows[0].file_hash === hash
  }

  async updateIndexState(id: string, hash: string): Promise<void> {
    await this.query(
      `INSERT INTO index_state (file_path, file_hash, indexed_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (file_path) DO UPDATE SET
         file_hash = EXCLUDED.file_hash, indexed_at = EXCLUDED.indexed_at`,
      [id, hash, new Date().toISOString()]
    )
  }

  async getAllEmbeddings(): Promise<Array<{ id: string; source: string; embedding: number[] }>> {
    const rows = await this.query<{ id: string; source: string; embedding: string }>(
      'SELECT id, source, embedding FROM chats WHERE embedding IS NOT NULL'
    )
    return rows.map(r => ({ id: r.id, source: r.source, embedding: JSON.parse(r.embedding) as number[] }))
  }

  async getSources(): Promise<string[]> {
    const rows = await this.query<{ source: string }>('SELECT DISTINCT source FROM chats')
    return rows.map(r => r.source)
  }

  async getChatCount(): Promise<number> {
    const rows = await this.query<{ count: string }>('SELECT COUNT(*) as count FROM chats')
    return parseInt(rows[0]?.count ?? '0', 10)
  }

  async getChatById(id: string): Promise<ChatNode | null> {
    const rows = await this.query<ChatRow>(
      `SELECT ${CHAT_COLUMNS} FROM chats WHERE id = $1`,
      [id]
    )
    return rows.length === 0 ? null : rowToChat(rows[0])
  }

  async getChatChunks(chatId: string): Promise<Chunk[]> {
    const rows = await this.query<{ id: string; chat_id: string; chunk_index: number; text: string }>(
      'SELECT id, chat_id, chunk_index, text FROM chunks WHERE chat_id = $1 ORDER BY chunk_index',
      [chatId]
    )
    return rows.map(r => ({ id: r.id, chatId: r.chat_id, chunkIndex: r.chunk_index, text: r.text }))
  }

  async getChatsById(ids: string[]): Promise<ChatNode[]> {
    if (ids.length === 0) return []
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(', ')
    const rows = await this.query<ChatRow>(
      `SELECT ${CHAT_COLUMNS} FROM chats WHERE id IN (${placeholders})`,
      ids
    )
    return rows.map(rowToChat)
  }

  async getAllChats(): Promise<ChatNode[]> {
    const rows = await this.query<ChatRow>(
      `SELECT ${CHAT_COLUMNS} FROM chats ORDER BY date DESC`
    )
    return rows.map(rowToChat)
  }

  async getChatIdsBySource(source: string): Promise<string[]> {
    const rows = await this.query<{ id: string }>('SELECT id FROM chats WHERE source = $1', [source])
    return rows.map(r => r.id)
  }

  async getChatIdsWithPrefix(prefix: string): Promise<string[]> {
    const rows = await this.query<{ id: string }>(
      'SELECT id FROM chats WHERE id = $1 OR starts_with(id, $2) ORDER BY id',
      [prefix, `${prefix}:`]
    )
    return rows.map(r => r.id)
  }

  async deleteChats(ids: string[]): Promise<void> {
    if (ids.length === 0) return
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(', ')
    await this.query(`DELETE FROM chunks WHERE chat_id IN (${placeholders})`, ids)
    await this.query(`DELETE FROM index_state WHERE file_path IN (${placeholders})`, ids)
    await this.query(`DELETE FROM chats WHERE id IN (${placeholders})`, ids)
  }

  async upsertChatRaw(chat: ChatNode): Promise<void> {
    await this.query(
      `INSERT INTO chats (id, title, date, source, summary, tags, embedding, indexed_at, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title, date = EXCLUDED.date, source = EXCLUDED.source,
         summary = EXCLUDED.summary, tags = EXCLUDED.tags,
         embedding = EXCLUDED.embedding, indexed_at = EXCLUDED.indexed_at,
         metadata = EXCLUDED.metadata`,
      [
        chat.id, chat.title, chat.date, chat.source, chat.summary,
        JSON.stringify(chat.tags),
        chat.embedding ? JSON.stringify(chat.embedding) : null,
        new Date().toISOString(),
        chat.metadata ? JSON.stringify(chat.metadata) : null,
      ]
    )
  }

  async getSyncQueue(): Promise<Array<{ id: number; table_name: string; record_id: string; operation: string; payload: string }>> {
    return this.query<{ id: number; table_name: string; record_id: string; operation: string; payload: string }>(
      'SELECT id, table_name, record_id, operation, payload FROM sync_queue ORDER BY id'
    )
  }

  async deleteSyncQueueItems(ids: number[]): Promise<void> {
    if (ids.length === 0) return
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(', ')
    await this.query(`DELETE FROM sync_queue WHERE id IN (${placeholders})`, ids as unknown[])
  }

  async clearAll(): Promise<void> {
    await this.exec('DELETE FROM sync_queue')
    await this.exec('DELETE FROM chunks')
    await this.exec('DELETE FROM chats')
    await this.exec('DELETE FROM index_state')
  }
}
