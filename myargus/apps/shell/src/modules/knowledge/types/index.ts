export interface ChatNode {
  id: string
  title: string
  date: string
  source: 'claude' | 'chatgpt' | 'gemini' | string
  summary: string
  tags: string[]
  embedding?: number[]
  // Source-specific fields kept verbatim, e.g. a memory's key/type/applies_to.
  // Local-only: never pushed to knowledge_chats.
  metadata?: Record<string, unknown>
}

export interface Chunk {
  id: string
  chatId: string
  chunkIndex: number
  text: string
  embedding?: number[]
}

export interface Entity {
  id: string
  label: string
  type: 'PER' | 'ORG' | 'LOC' | 'MISC' | 'TECH' | 'PROJECT' | string
  aliases: string[]
}

export interface GraphEdge {
  fromId: string
  toId: string
  edgeType: 'similar' | 'mentions' | 'belongs_to' | 'continues' | 'theme'
  weight: number
}

export interface Cluster {
  id: string
  label: string
  chatIds: string[]
}

export interface SearchResult {
  id: string
  title: string
  date: string
  source: string
  // Cosine similarity in the app's own embedding space. null for a hit that only
  // agent-memory returned: its score is in a different vector space, so it is
  // ranked by position (see lib/rank-merge.ts) and never shown as a percentage.
  similarity: number | null
  /** agent-memory's /api/searchMemories returned this entry. */
  viaMemoryMcp?: boolean
  /** No local node exists for it (memory not synced yet), so there is no detail page. */
  remoteOnly?: boolean
  snippet?: string
}

export interface KnowledgeSettings {
  embeddingModel: 'Xenova/nomic-embed-text-v1' | 'Xenova/all-MiniLM-L6-v2'
  similarityThreshold: number
  topKResults: number
  reclusterEvery: number
  lastSync: string | null
  localChatCount: number
}

export interface Message {
  role: 'human' | 'assistant'
  content: string
}

export interface ParsedChat {
  node: ChatNode
  messages: Message[]
  /** The id this chat was stored under before ids were made unique; set only for Claude markdown. */
  legacyId?: string
}

export interface IngestProgress {
  stage: 'parse' | 'chunk' | 'embed' | 'ner' | 'store' | 'edges' | 'cluster' | 'done'
  chatIndex: number
  chatTotal: number
  label: string
}
