import type { ChatNode, Cluster, GraphEdge } from '../types'
import { isLocalOnlySource } from './db-store'

// Guards on the push side of sync: local-only nodes (source: 'memory') must not
// reach knowledge_chats, and edges/clusters must not reference them either —
// they'd point at rows Supabase never has. DBStore already keeps them out of
// sync_queue; the payload filter covers anything queued before that rule.

export function syncableChatPayloads(items: Array<{ table_name: string; payload: string }>): ChatNode[] {
  return items
    .filter(i => i.table_name === 'chats')
    .map(i => JSON.parse(i.payload) as ChatNode)
    .filter(node => !isLocalOnlySource(node.source))
}

export function syncableEdges(edges: GraphEdge[], localOnlyIds: Set<string>): GraphEdge[] {
  return edges.filter(e => !localOnlyIds.has(e.fromId) && !localOnlyIds.has(e.toId))
}

export function syncableClusters(clusters: Cluster[], localOnlyIds: Set<string>): Cluster[] {
  return clusters
    .map(c => ({ ...c, chatIds: c.chatIds.filter(id => !localOnlyIds.has(id)) }))
    .filter(c => c.chatIds.length > 0)
}
