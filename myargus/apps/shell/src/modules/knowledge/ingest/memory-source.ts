import type { ParsedChat } from '../types'

// Row shape returned by agent-memory's POST /api/listMemories
// (privaterepo apps/agent-memory/src/types.ts `Memory`).
export interface Memory {
  id: string
  key: string
  content: string
  tags: string[]
  type: string | null
  created_at: string
  updated_at: string
  applies_to?: string[] | null
}

export interface MemoryMcpConfig {
  /** Worker origin, e.g. the memory Worker origin — a trailing slash is fine. */
  baseUrl: string
  /** agent-memory's MCP_AUTH_TOKEN. */
  token: string
}

// listMemories returns newest-first and has no pagination, so a full page means
// older memories may be missing — callers must not prune on a full page.
export const MEMORY_LIST_LIMIT = 500

export class MemoryMcpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = 'MemoryMcpError'
  }
}

export async function fetchMemories(config: MemoryMcpConfig, fetchImpl: typeof fetch = fetch): Promise<Memory[]> {
  const base = config.baseUrl.replace(/\/+$/, '')
  const res = await fetchImpl(`${base}/api/listMemories`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ limit: MEMORY_LIST_LIMIT }),
  })
  if (!res.ok) {
    const detail = await res.text()
    throw new MemoryMcpError(res.status, `agent-memory listMemories failed (${res.status}): ${detail.slice(0, 200)}`)
  }
  const body: unknown = await res.json()
  if (!Array.isArray(body)) {
    throw new Error('agent-memory listMemories: expected an array of memories')
  }
  return body as Memory[]
}

// Row shape returned by agent-memory's POST /api/searchMemories: a Memory plus a
// similarity in agent-memory's own (bge) vector space. That score is not
// comparable with the knowledge app's nomic scores — merge hits by rank.
export interface MemorySearchHit extends Memory {
  similarity?: number
}

export const MEMORY_SEARCH_LIMIT = 10

export async function searchMemories(
  config: MemoryMcpConfig,
  query: string,
  limit: number = MEMORY_SEARCH_LIMIT,
  fetchImpl: typeof fetch = fetch,
): Promise<MemorySearchHit[]> {
  const base = config.baseUrl.replace(/\/+$/, '')
  const res = await fetchImpl(`${base}/api/searchMemories`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ query, limit }),
  })
  if (!res.ok) {
    const detail = await res.text()
    throw new MemoryMcpError(res.status, `agent-memory searchMemories failed (${res.status}): ${detail.slice(0, 200)}`)
  }
  const body: unknown = await res.json()
  if (!Array.isArray(body)) {
    throw new Error('agent-memory searchMemories: expected an array of memories')
  }
  return body as MemorySearchHit[]
}

export function memoryNodeId(key: string): string {
  return `memory:${key}`
}

export function memoryToParsedChat(memory: Memory): ParsedChat {
  return {
    node: {
      id: memoryNodeId(memory.key),
      title: memory.key,
      date: memory.updated_at.slice(0, 10),
      source: 'memory',
      summary: memory.content.slice(0, 500),
      tags: memory.tags ?? [],
      metadata: {
        memoryId: memory.id,
        key: memory.key,
        type: memory.type ?? null,
        tags: memory.tags ?? [],
        appliesTo: memory.applies_to ?? null,
        createdAt: memory.created_at,
        updatedAt: memory.updated_at,
      },
    },
    messages: [{ role: 'assistant', content: memory.content }],
  }
}
