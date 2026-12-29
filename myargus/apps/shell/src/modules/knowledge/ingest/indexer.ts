import type { ChatNode, Chunk, Entity, IngestProgress, Message } from '../types'
import { detectFormat, parseClaudeMarkdown, parseChatGPTJson, parseClaudeJson } from './parser'
import { chunkMessages } from './chunker'
import { db } from '../lib/db-client'
import { embedClient } from '../lib/embed-client'
import { sha256, similarityEdges } from './similarity'
import { putGraphEdges, putEntities, putChatEntities, getGraphEdges, getChatEntities, getEntities, clearClusters, putClusters } from '../lib/idb'
import { buildClusters, incrementChatsSinceCluster, shouldRecluster, resetChatsSinceCluster } from '../graph/louvain'

function deduplicateEntities(entities: Entity[]): Entity[] {
  const seen = new Map<string, Entity>()
  for (const e of entities) {
    const key = e.label.toLowerCase()
    if (!seen.has(key)) seen.set(key, e)
  }
  return [...seen.values()]
}

function isChatExtension(storedText: string, incomingText: string): boolean {
  if (storedText.length === 0) return false
  return incomingText === storedText
    || incomingText.startsWith(`${storedText}\n\nHuman: `)
    || incomingText.startsWith(`${storedText}\n\nAssistant: `)
}

async function resolveMarkdownChatId(
  node: ChatNode,
  legacyId: string,
  messages: Message[],
  hash: string,
): Promise<{ skipped: true } | { skipped: false; targetId: string; chunks: Chunk[] | null }> {
  const candidates = await db.getChatIdsWithPrefix(legacyId)
  const indexStateIds = new Set<string>([node.id, legacyId, ...candidates])
  for (const id of indexStateIds) {
    if (await db.checkIndexState(id, hash)) return { skipped: true }
  }

  const previewChunks = chunkMessages(node.id, messages)
  const incomingText = previewChunks.map(c => c.text).join('\n\n')

  let bestPrefixMatch: { id: string; length: number } | null = null
  let fallbackMatch: string | null = null

  for (const candId of candidates) {
    const storedChunks = await db.getChatChunks(candId)
    if (storedChunks.length > 0) {
      const storedText = storedChunks.map(c => c.text).join('\n\n')
      if (isChatExtension(storedText, incomingText)) {
        const isBetter = bestPrefixMatch === null
          || storedText.length > bestPrefixMatch.length
          || (storedText.length === bestPrefixMatch.length && candId === node.id)
        if (isBetter) bestPrefixMatch = { id: candId, length: storedText.length }
      }
      continue
    }

    // Synced chats pulled from Supabase have no local chunks; match node.id
    // directly or legacyId by its first-assistant summary.
    if (candId === node.id) {
      fallbackMatch = candId
    } else if (candId === legacyId && fallbackMatch === null) {
      const legacyChat = await db.getChatById(legacyId)
      if (legacyChat && legacyChat.summary === node.summary) {
        fallbackMatch = legacyId
      }
    }
  }

  if (bestPrefixMatch !== null) {
    return {
      skipped: false,
      targetId: bestPrefixMatch.id,
      chunks: bestPrefixMatch.id === node.id ? previewChunks : null,
    }
  }
  if (fallbackMatch !== null) {
    return {
      skipped: false,
      targetId: fallbackMatch,
      chunks: fallbackMatch === node.id ? previewChunks : null,
    }
  }

  // No stored chat is an earlier version of this one. Use node.id if free;
  // otherwise another chat already occupies this date + title + opening
  // message, so assign the next free suffix.
  const occupied = new Set(candidates)
  if (!occupied.has(node.id)) {
    return { skipped: false, targetId: node.id, chunks: previewChunks }
  }
  let suffix = 2
  while (occupied.has(`${node.id}:${suffix}`)) suffix++
  return { skipped: false, targetId: `${node.id}:${suffix}`, chunks: null }
}

export async function indexFile(
  filename: string,
  content: string,
  onProgress: (p: IngestProgress) => void,
): Promise<{ indexed: number; skipped: number }> {
  const format = detectFormat(filename, content)
  if (format === 'unknown') return { indexed: 0, skipped: 0 }

  onProgress({ stage: 'parse', chatIndex: 0, chatTotal: 0, label: filename })
  await new Promise<void>(r => setTimeout(r, 0))
  const data = format !== 'claude' ? JSON.parse(content) : null
  const parsed = format === 'claude'
    ? [parseClaudeMarkdown(filename, content)]
    : format === 'chatgpt-json'
      ? parseChatGPTJson(data)
      : parseClaudeJson(data)

  const total = parsed.length
  let indexed = 0
  let skipped = 0

  // Load existing embeddings once — reused for similarity across all chats in this file
  const existingEmbeddings = await db.getAllEmbeddings()

  for (let i = 0; i < parsed.length; i++) {
    const { node, messages, legacyId } = parsed[i]
    if (messages.length === 0) { skipped++; continue }

    // Dedup check
    const fullText = messages.map(m => m.content).join('\n')
    const hash = await sha256(fullText)
    let targetId = node.id
    let precomputedChunks: Chunk[] | null = null

    if (legacyId !== undefined) {
      const resolved = await resolveMarkdownChatId(node, legacyId, messages, hash)
      if (resolved.skipped) { skipped++; continue }
      targetId = resolved.targetId
      precomputedChunks = resolved.chunks
    } else if (await db.checkIndexState(node.id, hash)) {
      skipped++
      continue
    }

    const targetNode: ChatNode = targetId === node.id ? node : { ...node, id: targetId }

    onProgress({ stage: 'chunk', chatIndex: i, chatTotal: total, label: targetNode.title })
    const chunks = precomputedChunks ?? chunkMessages(targetId, messages)

    // Embed summary
    onProgress({ stage: 'embed', chatIndex: i, chatTotal: total, label: targetNode.title })
    const summaryText = targetNode.summary || fullText.slice(0, 2000)
    const summaryEmbedding = await embedClient.embed(summaryText)
    targetNode.embedding = summaryEmbedding

    // Embed chunks
    const embeddedChunks = []
    for (const chunk of chunks) {
      const embedding = await embedClient.embed(chunk.text)
      embeddedChunks.push({ ...chunk, embedding })
    }

    // NER on first 5k chars (bert-base-NER has a 512-token limit)
    onProgress({ stage: 'ner', chatIndex: i, chatTotal: total, label: targetNode.title })
    const nerText = fullText.slice(0, 5000)
    let entities: Entity[] = []
    try {
      entities = await embedClient.nerEntities(nerText)
    } catch { /* NER failure is non-fatal */ }

    // Store
    onProgress({ stage: 'store', chatIndex: i, chatTotal: total, label: targetNode.title })
    await db.upsertChat(targetNode)
    await db.upsertChunks(embeddedChunks)
    await db.updateIndexState(targetId, hash)

    // Entities → IndexedDB
    const deduped = deduplicateEntities(entities)
    if (deduped.length > 0) {
      await putEntities(deduped)
      await putChatEntities(targetId, deduped.map(e => e.id))
    }

    // Similarity edges from existing chats
    onProgress({ stage: 'edges', chatIndex: i, chatTotal: total, label: targetNode.title })
    const edges = similarityEdges(targetId, summaryEmbedding, existingEmbeddings)

    if (edges.length > 0) await putGraphEdges(targetId, edges)

    const previous = existingEmbeddings.findIndex(e => e.id === targetId)
    if (previous >= 0) existingEmbeddings.splice(previous, 1)
    existingEmbeddings.push({ id: targetId, source: targetNode.source, embedding: summaryEmbedding })
    indexed++
    incrementChatsSinceCluster()
  }

  // Re-cluster when threshold reached
  if (indexed > 0 && shouldRecluster()) {
    onProgress({ stage: 'cluster', chatIndex: total, chatTotal: total, label: 'Running Louvain clustering…' })
    try {
      const [allEdges, chatEntities, entities] = await Promise.all([
        getGraphEdges(),
        getChatEntities(),
        getEntities(),
      ])
      const clusters = buildClusters(allEdges, chatEntities, entities)
      if (clusters.length > 0) {
        await clearClusters()
        await putClusters(clusters)
        resetChatsSinceCluster()
      }
    } catch (error) {
      console.warn(`knowledge: clustering failed after indexing ${filename}; chats-since-cluster counter left unreset`, error)
    }
  }

  onProgress({ stage: 'done', chatIndex: total, chatTotal: total, label: `${indexed} indexed, ${skipped} skipped` })
  return { indexed, skipped }
}
