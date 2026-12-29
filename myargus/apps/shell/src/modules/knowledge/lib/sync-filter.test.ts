// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { syncableChatPayloads, syncableClusters, syncableEdges } from './sync-filter'
import type { GraphEdge } from '../types'

const local = new Set(['memory:a'])

function edge(fromId: string, toId: string): GraphEdge {
  return { fromId, toId, edgeType: 'similar', weight: 0.9 }
}

describe('sync filters', () => {
  it('drops queued payloads for local-only sources', () => {
    const items = [
      { table_name: 'chats', payload: JSON.stringify({ id: 'c1', source: 'claude' }) },
      { table_name: 'chats', payload: JSON.stringify({ id: 'memory:a', source: 'memory' }) },
    ]
    expect(syncableChatPayloads(items).map(n => n.id)).toEqual(['c1'])
  })

  it('drops edges that touch a local-only node in either direction', () => {
    const edges = [edge('c1', 'c2'), edge('memory:a', 'c1'), edge('c2', 'memory:a')]
    expect(syncableEdges(edges, local)).toEqual([edge('c1', 'c2')])
  })

  it('strips local-only ids from clusters and drops clusters left empty', () => {
    const clusters = [
      { id: 'k1', label: 'mixed', chatIds: ['c1', 'memory:a'] },
      { id: 'k2', label: 'memory only', chatIds: ['memory:a'] },
    ]
    expect(syncableClusters(clusters, local)).toEqual([{ id: 'k1', label: 'mixed', chatIds: ['c1'] }])
  })
})
