import '../knowledge-seed'
import { FIXTURE_CHATS } from '../knowledge-fixtures'
import type { ChatNode, Chunk } from '../../modules/knowledge/types'

// Stands in for the knowledge module's lib/db-client.ts (the PGlite worker) in the shell harness.
const chats = new Map(FIXTURE_CHATS.map(chat => [chat.id, chat]))

export const db = {
  async getChatCount(): Promise<number> {
    return chats.size
  },
  async getSources(): Promise<string[]> {
    return [...new Set([...chats.values()].map(chat => chat.source))]
  },
  async getAllEmbeddings(): Promise<Array<{ id: string; source: string; embedding: number[] }>> {
    return [...chats.values()].map(chat => ({ id: chat.id, source: chat.source, embedding: chat.embedding ?? [] }))
  },
  async getChatsById(ids: string[]): Promise<ChatNode[]> {
    return ids.flatMap(id => chats.get(id) ?? [])
  },
  async getAllChats(): Promise<ChatNode[]> {
    return [...chats.values()].sort((a, b) => b.date.localeCompare(a.date))
  },
  async getChatById(id: string): Promise<ChatNode | null> {
    return chats.get(id) ?? null
  },
  async getChatChunks(chatId: string): Promise<Chunk[]> {
    const chat = chats.get(chatId)
    return chat ? [{ id: `${chatId}:0`, chatId, chunkIndex: 0, text: chat.summary }] : []
  },
}
