// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  fetchMemories,
  memoryToParsedChat,
  MEMORY_LIST_LIMIT,
  MemoryMcpError,
  searchMemories,
  type Memory,
} from './memory-source'

const memory: Memory = {
  id: '5b1c',
  key: 'fact_bitwarden',
  content: 'Bitwarden is the source of truth for every credential.',
  tags: ['bitwarden', 'local'],
  type: 'fact',
  created_at: '2026-09-30T10:22:12.272Z',
  updated_at: '2026-10-06T02:08:02.053Z',
  applies_to: ['privaterepo'],
}

const config = { baseUrl: 'https://memory.example.test/', token: 'test-token' }

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('fetchMemories', () => {
  it('POSTs to /api/listMemories with the bearer token and a limit', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse([memory]))
    const result = await fetchMemories(config, fetchImpl)

    expect(result).toEqual([memory])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://memory.example.test/api/listMemories')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-token')
    expect(JSON.parse(init?.body as string)).toEqual({ limit: MEMORY_LIST_LIMIT })
  })

  it('throws MemoryMcpError with the status on a non-2xx response', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({ error: 'Unauthorized' }, 401))
    await expect(fetchMemories(config, fetchImpl)).rejects.toMatchObject({
      name: 'MemoryMcpError',
      status: 401,
    })
    await expect(fetchMemories(config, fetchImpl)).rejects.toBeInstanceOf(MemoryMcpError)
  })

  it('rejects a body that is not an array of memories', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({ memories: [] }))
    await expect(fetchMemories(config, fetchImpl)).rejects.toThrow(/expected an array/)
  })
})

describe('memoryToParsedChat', () => {
  it('maps a memory to a source: memory node with its fields kept as metadata', () => {
    const { node, messages } = memoryToParsedChat(memory)

    expect(node).toEqual({
      id: 'memory:fact_bitwarden',
      title: 'fact_bitwarden',
      date: '2026-10-06',
      source: 'memory',
      summary: memory.content,
      tags: ['bitwarden', 'local'],
      metadata: {
        memoryId: '5b1c',
        key: 'fact_bitwarden',
        type: 'fact',
        tags: ['bitwarden', 'local'],
        appliesTo: ['privaterepo'],
        createdAt: memory.created_at,
        updatedAt: memory.updated_at,
      },
    })
    expect(messages).toEqual([{ role: 'assistant', content: memory.content }])
  })

  it('caps the summary at 500 chars and tolerates missing optional fields', () => {
    const long: Memory = { ...memory, content: 'x'.repeat(900), type: null, applies_to: undefined }
    const { node } = memoryToParsedChat(long)
    expect(node.summary).toHaveLength(500)
    expect(node.metadata).toMatchObject({ type: null, appliesTo: null })
  })
})

describe('searchMemories', () => {
  it('POSTs the query and limit to /api/searchMemories with the bearer token', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse([{ ...memory, similarity: 0.91 }]))
    const result = await searchMemories(config, 'bitwarden', 7, fetchImpl)

    expect(result).toEqual([{ ...memory, similarity: 0.91 }])
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://memory.example.test/api/searchMemories')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-token')
    expect(JSON.parse(init?.body as string)).toEqual({ query: 'bitwarden', limit: 7 })
  })

  it('throws MemoryMcpError on a non-2xx response', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({ error: 'Unauthorized' }, 401))
    await expect(searchMemories(config, 'q', 5, fetchImpl)).rejects.toMatchObject({ name: 'MemoryMcpError', status: 401 })
  })

  it('rejects a body that is not an array', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({ results: [] }))
    await expect(searchMemories(config, 'q', 5, fetchImpl)).rejects.toThrow(/expected an array/)
  })
})
