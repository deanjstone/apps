import Graph from 'graphology'
import louvain from 'graphology-communities-louvain'
import type { GraphEdge, Cluster } from '../types'

const RECLUSTER_KEY = 'knowledge_chats_since_cluster'
const RECLUSTER_THRESHOLD = 50

export function getChatsSinceCluster(): number {
  return parseInt(localStorage.getItem(RECLUSTER_KEY) ?? '0', 10)
}

export function incrementChatsSinceCluster(): number {
  const next = getChatsSinceCluster() + 1
  localStorage.setItem(RECLUSTER_KEY, String(next))
  return next
}

export function resetChatsSinceCluster(): void {
  localStorage.setItem(RECLUSTER_KEY, '0')
}

export function shouldRecluster(): boolean {
  return getChatsSinceCluster() >= RECLUSTER_THRESHOLD
}

function deriveLabel(
  chatIds: string[],
  chatEntities: Map<string, string[]>,
  entityLabels: Map<string, string>,
): string {
  const counts = new Map<string, number>()
  for (const chatId of chatIds) {
    for (const entityId of chatEntities.get(chatId) ?? []) {
      const label = entityLabels.get(entityId)
      if (label) counts.set(label, (counts.get(label) ?? 0) + 1)
    }
  }
  if (counts.size === 0) return 'Uncategorised'
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
}

// The graph is undirected and non-multi, so an edge and its reverse are one
// pair. When a pair repeats, the stronger similarity wins.
export function buildGraph(edges: GraphEdge[]): Graph {
  const graph = new Graph({ multi: false, type: 'undirected' })

  for (const e of edges) {
    if (!graph.hasNode(e.fromId)) graph.addNode(e.fromId)
    if (!graph.hasNode(e.toId)) graph.addNode(e.toId)
    if (graph.hasEdge(e.fromId, e.toId)) {
      const existing = graph.getEdgeAttribute(e.fromId, e.toId, 'weight') as number
      if (e.weight > existing) graph.setEdgeAttribute(e.fromId, e.toId, 'weight', e.weight)
    } else {
      graph.addEdge(e.fromId, e.toId, { weight: e.weight })
    }
  }

  return graph
}

export function buildClusters(
  edges: GraphEdge[],
  chatEntities: Array<{ chatId: string; entityIds: string[] }>,
  entities: Array<{ id: string; label: string }>,
): Cluster[] {
  if (edges.length === 0) return []

  const graph = buildGraph(edges)

  if (graph.order < 2) return []

  const communities = louvain(graph, { randomWalk: false })

  // Group chat IDs by community id
  const groups = new Map<number | string, string[]>()
  for (const [nodeId, communityId] of Object.entries(communities)) {
    if (!groups.has(communityId)) groups.set(communityId, [])
    groups.get(communityId)!.push(nodeId)
  }

  const chatEntityMap = new Map<string, string[]>(
    chatEntities.map(ce => [ce.chatId, ce.entityIds]),
  )
  const entityLabelMap = new Map<string, string>(
    entities.map(e => [e.id, e.label]),
  )

  return [...groups.entries()].map(([communityId, chatIds]) => ({
    id: `cluster-${communityId}`,
    label: deriveLabel(chatIds, chatEntityMap, entityLabelMap),
    chatIds,
  }))
}
