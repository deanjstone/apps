// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildClusters,
  buildGraph,
  getChatsSinceCluster,
  incrementChatsSinceCluster,
  resetChatsSinceCluster,
  shouldRecluster,
} from './louvain'
import type { GraphEdge } from '../types'

const edge = (fromId: string, toId: string, weight = 0.9): GraphEdge => ({ fromId, toId, edgeType: 'similar', weight })

beforeEach(() => {
  localStorage.clear()
})

describe('recluster counter', () => {
  it('starts at zero and counts chats in localStorage', () => {
    expect(getChatsSinceCluster()).toBe(0)
    expect(incrementChatsSinceCluster()).toBe(1)
    expect(incrementChatsSinceCluster()).toBe(2)
    expect(localStorage.getItem('knowledge_chats_since_cluster')).toBe('2')
  })

  it('asks for a recluster from 50 chats and resets to zero', () => {
    localStorage.setItem('knowledge_chats_since_cluster', '49')
    expect(shouldRecluster()).toBe(false)
    incrementChatsSinceCluster()
    expect(shouldRecluster()).toBe(true)
    resetChatsSinceCluster()
    expect(getChatsSinceCluster()).toBe(0)
    expect(shouldRecluster()).toBe(false)
  })
})

describe('buildClusters', () => {
  it('returns no clusters for no edges', () => {
    expect(buildClusters([], [], [])).toEqual([])
  })

  it('returns no clusters for a lone self-loop', () => {
    expect(buildClusters([edge('a', 'a')], [], [])).toEqual([])
  })

  it('splits two disconnected triangles and labels each by its most frequent entity', () => {
    const edges = [
      edge('a1', 'a2'), edge('a2', 'a3'), edge('a1', 'a3'),
      edge('b1', 'b2'), edge('b2', 'b3'), edge('b1', 'b3'),
      // Same key again: ignored rather than added twice.
      edge('a1', 'a2', 0.5),
    ]
    const chatEntities = [
      { chatId: 'a1', entityIds: ['e-react', 'e-vite'] },
      { chatId: 'a2', entityIds: ['e-react'] },
      { chatId: 'b1', entityIds: ['e-unknown'] },
    ]
    const entities = [
      { id: 'e-react', label: 'React' },
      { id: 'e-vite', label: 'Vite' },
    ]

    const clusters = buildClusters(edges, chatEntities, entities)

    expect(clusters).toHaveLength(2)
    const byLabel = Object.fromEntries(clusters.map(c => [c.label, [...c.chatIds].sort()]))
    expect(byLabel).toEqual({
      React: ['a1', 'a2', 'a3'],
      Uncategorised: ['b1', 'b2', 'b3'],
    })
    for (const cluster of clusters) expect(cluster.id).toMatch(/^cluster-\d+$/)
  })

  it('builds clusters when an edge and its reverse are both present', () => {
    const edges = [
      edge('a', 'b'), edge('b', 'a'),
      edge('b', 'c'), edge('a', 'c'),
    ]

    const clusters = buildClusters(edges, [], [])

    expect(clusters).toHaveLength(1)
    expect([...clusters[0].chatIds].sort()).toEqual(['a', 'b', 'c'])
  })
})

describe('buildGraph', () => {
  it('counts an edge and its reverse as one pair', () => {
    const graph = buildGraph([edge('a', 'b'), edge('b', 'a')])

    expect(graph.order).toBe(2)
    expect(graph.size).toBe(1)
  })

  it('keeps the higher weight when a pair repeats, in either direction', () => {
    expect(buildGraph([edge('a', 'b', 0.4), edge('b', 'a', 0.8)]).getEdgeAttribute('a', 'b', 'weight')).toBe(0.8)
    expect(buildGraph([edge('a', 'b', 0.8), edge('b', 'a', 0.4)]).getEdgeAttribute('a', 'b', 'weight')).toBe(0.8)
    expect(buildGraph([edge('a', 'b', 0.8), edge('a', 'b', 0.4)]).getEdgeAttribute('a', 'b', 'weight')).toBe(0.8)
  })
})
