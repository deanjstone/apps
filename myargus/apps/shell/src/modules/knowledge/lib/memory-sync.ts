import { db } from './db-client'
import { embedClient } from './embed-client'
import { putGraphEdges } from './idb'
import { invalidateEmbeddingCache } from './search'
import { getMemoryMcpConfig } from './settings'
import { fetchMemories } from '../ingest/memory-source'
import { indexMemories, type MemoryIndexResult } from '../ingest/memory-indexer'

export async function syncMemoryNodes(): Promise<MemoryIndexResult> {
  const config = getMemoryMcpConfig()
  if (!config) throw new Error('agent-memory is not configured')
  const memories = await fetchMemories(config)
  const result = await indexMemories(memories, {
    store: db,
    embed: text => embedClient.embed(text),
    putGraphEdges,
  })
  invalidateEmbeddingCache()
  return result
}
