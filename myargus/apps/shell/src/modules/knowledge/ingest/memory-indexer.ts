import type { GraphEdge } from '../types'
import type { DBStore } from '../lib/db-store'
import { MEMORY_LIST_LIMIT, memoryNodeId, memoryToParsedChat, type Memory } from './memory-source'
import { sha256, similarityEdges } from './similarity'

export interface MemoryIndexDeps {
  store: DBStore
  embed: (text: string) => Promise<number[]>
  putGraphEdges: (nodeId: string, edges: GraphEdge[]) => Promise<void>
}

export interface MemoryIndexResult {
  indexed: number
  skipped: number
  removed: number
}

// Memory nodes are a local cache of agent-memory: re-pulled and re-embedded in the
// app's own space (the configured local model, nomic by default) so they can
// get similarity edges to chats. DBStore keeps source: 'memory' out of
// sync_queue, so none of this reaches knowledge_chats.
export async function indexMemories(
  memories: Memory[],
  deps: MemoryIndexDeps,
  { listLimit = MEMORY_LIST_LIMIT }: { listLimit?: number } = {},
): Promise<MemoryIndexResult> {
  const { store, embed, putGraphEdges } = deps
  const existingEmbeddings = await store.getAllEmbeddings()
  let indexed = 0
  let skipped = 0

  for (const memory of memories) {
    const { node, messages } = memoryToParsedChat(memory)
    const hash = await sha256(JSON.stringify([memory.content, node.metadata]))
    if (await store.checkIndexState(node.id, hash)) { skipped++; continue }

    const embedding = await embed(memory.content.slice(0, 2000))
    node.embedding = embedding
    await store.upsertChat(node)
    await store.upsertChunks([{ id: `${node.id}:0`, chatId: node.id, chunkIndex: 0, text: messages[0].content, embedding }])
    await store.updateIndexState(node.id, hash)

    await putGraphEdges(node.id, similarityEdges(node.id, embedding, existingEmbeddings))

    const previous = existingEmbeddings.findIndex(e => e.id === node.id)
    if (previous >= 0) existingEmbeddings.splice(previous, 1)
    existingEmbeddings.push({ id: node.id, source: node.source, embedding })
    indexed++
  }

  // A full page may be truncated (listMemories has no pagination), so only a
  // short page proves a local memory node was forgotten upstream.
  let removed = 0
  if (memories.length < listLimit) {
    const current = new Set(memories.map(m => memoryNodeId(m.key)))
    const stale = (await store.getChatIdsBySource('memory')).filter(id => !current.has(id))
    await store.deleteChats(stale)
    for (const id of stale) await putGraphEdges(id, [])
    removed = stale.length
  }

  return { indexed, skipped, removed }
}
