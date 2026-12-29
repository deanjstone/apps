import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { db } from './db-client'
import { putGraphEdges, putClusters, getClusters, getGraphEdges } from './idb'
import { syncableChatPayloads, syncableClusters, syncableEdges } from './sync-filter'
import type { GraphEdge, Cluster } from '../types'

// When this device last synced, by its own clock. Shown in Settings only.
const LAST_SYNC_KEY = 'knowledge_last_sync'
// The newest knowledge_chats.updated_at a pull has returned: the server's
// clock, so device clock skew can't skip edits. A new key, so a
// device-clock value stored under LAST_SYNC_KEY before the cursor existed is never used.
const WATERMARK_KEY = 'knowledge_sync_watermark'
// A row updated in a transaction that commits after a pull can carry an
// updated_at just below the watermark, so each pull reaches back this far.
// Re-pulling a row is harmless: upsertChatRaw overwrites it in place.
const WATERMARK_OVERLAP_MS = 60_000
// What PostgREST returns when no unique constraint matches on_conflict.
const NO_MATCHING_KEY = '42P10'

export function getLastSync(): string | null {
  return localStorage.getItem(LAST_SYNC_KEY)
}

function setLastSync(ts: string) {
  localStorage.setItem(LAST_SYNC_KEY, ts)
}

// Upserts on the per-user key, so another user holding the same id
// can't fail the push. Until 20261011010000_knowledge_user_keys.sql is
// applied that key doesn't exist, so it retries on the old global one.
async function upsertOwnRows(table: string, rows: object[], key: string): Promise<{ message: string } | null> {
  const { error } = await supabase.from(table).upsert(rows, { onConflict: `user_id,${key}` })
  if (error?.code !== NO_MATCHING_KEY) return error
  const { error: legacyError } = await supabase.from(table).upsert(rows, { onConflict: key })
  return legacyError
}

export async function flushSyncQueue(session: Session): Promise<void> {
  const items = await db.getSyncQueue()
  if (items.length === 0) return

  const chatNodes = syncableChatPayloads(items)
  if (chatNodes.length > 0) {
    const chats = chatNodes.map(node => ({
      id: node.id,
      title: node.title,
      date: node.date || null,
      source: node.source,
      summary: node.summary,
      tags: node.tags ?? [],
      embedding: node.embedding ?? null,
      user_id: session.user.id,
    }))

    const error = await upsertOwnRows('knowledge_chats', chats, 'id')
    if (error) throw new Error(`Push error: ${error.message}`)
  }

  await db.deleteSyncQueueItems(items.map(i => i.id))

  const localOnlyIds = new Set(await db.getChatIdsBySource('memory'))

  // Push graph edges
  const allEdges = syncableEdges(await getGraphEdges(), localOnlyIds)
  if (allEdges.length > 0) {
    const edgeRows = allEdges.map(e => ({
      from_id: e.fromId,
      to_id: e.toId,
      edge_type: e.edgeType,
      weight: e.weight,
      user_id: session.user.id,
    }))
    const edgeError = await upsertOwnRows('knowledge_graph_edges', edgeRows, 'from_id,to_id,edge_type')
    if (edgeError) throw new Error(`Push edges error: ${edgeError.message}`)
  }

  // Push clusters
  const clusters = syncableClusters(await getClusters(), localOnlyIds)
  if (clusters.length > 0) {
    const rows = clusters.map(c => ({
      id: c.id,
      label: c.label,
      chat_ids: c.chatIds,
      user_id: session.user.id,
    }))
    const clusterError = await upsertOwnRows('knowledge_clusters', rows, 'id')
    if (clusterError) throw new Error(`Push clusters error: ${clusterError.message}`)
  }
}

export async function pullFromSupabase(session: Session): Promise<void> {
  const watermark = localStorage.getItem(WATERMARK_KEY)

  // Pull chats (incremental if we have a last sync timestamp)
  let chatQuery = supabase
    .from('knowledge_chats')
    .select('id, title, date, source, summary, tags, embedding, updated_at')
    .eq('user_id', session.user.id)
  if (watermark) {
    chatQuery = chatQuery.gt('updated_at', new Date(Date.parse(watermark) - WATERMARK_OVERLAP_MS).toISOString())
  }
  const { data: chats, error: chatError } = await chatQuery
  if (chatError) throw new Error(`Pull chats error: ${chatError.message}`)

  let newestUpdatedAt: number | null = null
  for (const row of chats ?? []) {
    const updatedAt = row.updated_at ? Date.parse(row.updated_at) : NaN
    if (!Number.isNaN(updatedAt) && (newestUpdatedAt === null || updatedAt > newestUpdatedAt)) newestUpdatedAt = updatedAt
    const embedding = row.embedding
      ? (typeof row.embedding === 'string' ? (JSON.parse(row.embedding) as number[]) : (row.embedding as number[]))
      : undefined
    await db.upsertChatRaw({
      id: row.id,
      title: row.title,
      date: row.date ?? '',
      source: row.source ?? '',
      summary: row.summary ?? '',
      tags: (row.tags as string[]) ?? [],
      embedding,
    })
  }

  // Pull graph edges (always full — lightweight)
  const { data: edges, error: edgeError } = await supabase
    .from('knowledge_graph_edges')
    .select('from_id, to_id, edge_type, weight')
    .eq('user_id', session.user.id)
  if (edgeError) throw new Error(`Pull edges error: ${edgeError.message}`)

  const edgesByChat = new Map<string, GraphEdge[]>()
  for (const e of edges ?? []) {
    const edge: GraphEdge = {
      fromId: e.from_id as string,
      toId: e.to_id as string,
      edgeType: e.edge_type as GraphEdge['edgeType'],
      weight: e.weight as number,
    }
    if (!edgesByChat.has(e.from_id as string)) edgesByChat.set(e.from_id as string, [])
    edgesByChat.get(e.from_id as string)!.push(edge)
  }
  for (const [chatId, chatEdges] of edgesByChat) {
    await putGraphEdges(chatId, chatEdges)
  }

  // Pull clusters (always full)
  const { data: clusters, error: clusterError } = await supabase
    .from('knowledge_clusters')
    .select('id, label, chat_ids')
    .eq('user_id', session.user.id)
  if (clusterError) throw new Error(`Pull clusters error: ${clusterError.message}`)

  const clusterList: Cluster[] = (clusters ?? []).map(c => ({
    id: c.id as string,
    label: (c.label as string) ?? '',
    chatIds: (c.chat_ids as string[]) ?? [],
  }))
  if (clusterList.length > 0) await putClusters(clusterList)

  if (newestUpdatedAt !== null) localStorage.setItem(WATERMARK_KEY, new Date(newestUpdatedAt).toISOString())
  setLastSync(new Date().toISOString())
}

// Sign-in, load and reconnect can each ask for a sync while another is running
// (). A second push would read the same queue and send it again, so callers
// for the same user share the run in flight; every caller sees its outcome.
const inFlight = new Map<string, Promise<void>>()

export function sync(session: Session): Promise<void> {
  const userId = session.user.id
  const running = inFlight.get(userId)
  if (running) return running

  const run = (async () => {
    await flushSyncQueue(session)
    await pullFromSupabase(session)
  })().finally(() => { inFlight.delete(userId) })
  inFlight.set(userId, run)
  return run
}
