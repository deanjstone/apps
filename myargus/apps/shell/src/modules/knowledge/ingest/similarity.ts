import type { GraphEdge } from '../types'

export const SIMILAR_EDGE_THRESHOLD = 0.78
const MAX_SIMILAR_EDGES = 10

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, normA = 0, normB = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB)
  return denom === 0 ? 0 : dot / denom
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

export function similarityEdges(
  nodeId: string,
  embedding: number[],
  existing: Array<{ id: string; embedding: number[] }>,
): GraphEdge[] {
  return existing
    .filter(e => e.id !== nodeId)
    .map(e => ({
      fromId: nodeId,
      toId: e.id,
      edgeType: 'similar' as const,
      weight: cosineSimilarity(embedding, e.embedding),
    }))
    .filter(e => e.weight >= SIMILAR_EDGE_THRESHOLD)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MAX_SIMILAR_EDGES)
}
