import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatNode } from '../types'

const mocks = vi.hoisted(() => ({
  chats: [] as unknown[],
  clusters: [] as unknown[],
}))

vi.mock('./db-client', () => ({
  db: { getAllChats: vi.fn(async () => mocks.chats) },
}))

vi.mock('./idb', () => ({
  getEntities: vi.fn(async () => []),
  getClusters: vi.fn(async () => mocks.clusters),
  getChatEntities: vi.fn(async () => []),
}))

import { buildOkfBundle } from './okf-export'

function makeChat(overrides: Partial<ChatNode> & { id: string; title: string }): ChatNode {
  return {
    date: '2026-03-04T10:00:00.000Z',
    source: 'claude',
    tags: [],
    summary: '',
    ...overrides,
  } as ChatNode
}

describe('buildOkfBundle chat file names', () => {
  beforeEach(() => {
    mocks.chats = []
    mocks.clusters = []
  })

  it('keeps every chat when two share a date and title', async () => {
    mocks.chats = [
      makeChat({ id: 'chat-a', title: 'Planning', summary: 'First conversation' }),
      makeChat({ id: 'chat-b', title: 'Planning', summary: 'Second conversation' }),
    ]

    const files = await buildOkfBundle()
    const chatFiles = [...files.keys()].filter(path => path.startsWith('chats/') && path !== 'chats/index.md')

    expect(chatFiles).toHaveLength(2)
    const bodies = chatFiles.map(path => files.get(path) ?? '')
    expect(bodies.some(body => body.includes('First conversation'))).toBe(true)
    expect(bodies.some(body => body.includes('Second conversation'))).toBe(true)
  })

  it('points the chats index at each distinct file', async () => {
    mocks.chats = [
      makeChat({ id: 'chat-a', title: 'Planning', summary: 'First conversation' }),
      makeChat({ id: 'chat-b', title: 'Planning', summary: 'Second conversation' }),
    ]

    const files = await buildOkfBundle()
    const index = files.get('chats/index.md') ?? ''
    const linked = [...index.matchAll(/\[\[(chats\/[^\]]+)\]\]/g)].map(match => match[1])

    expect(new Set(linked).size).toBe(2)
    for (const path of linked) {
      expect(files.has(`${path}.md`)).toBe(true)
    }
  })

  it('points cluster links at the file for the clustered chat', async () => {
    mocks.chats = [
      makeChat({ id: 'chat-a', title: 'Planning', summary: 'First conversation' }),
      makeChat({ id: 'chat-b', title: 'Planning', summary: 'Second conversation' }),
    ]
    mocks.clusters = [{ id: 'cluster-1', label: 'Work', chatIds: ['chat-b'] }]

    const files = await buildOkfBundle()
    const clusterDoc = files.get('clusters/work.md') ?? ''
    const linked = [...clusterDoc.matchAll(/\[\[(chats\/[^\]]+)\]\]/g)].map(match => match[1])
    const secondChatFile = [...files.entries()].find(
      ([path, body]) => path.startsWith('chats/') && body.includes('Second conversation'),
    )?.[0]

    expect(linked).toHaveLength(1)
    expect(secondChatFile).toBe(`${linked[0]}.md`)
  })

  it('keeps the current file name for a chat with a unique date and title', async () => {
    mocks.chats = [
      makeChat({ id: 'chat-a', title: 'Planning', date: '2026-03-04T10:00:00.000Z' }),
      makeChat({ id: 'chat-b', title: 'Other', date: '2026-03-05T10:00:00.000Z' }),
    ]

    const files = await buildOkfBundle()

    expect(files.has('chats/2026-03-04-planning.md')).toBe(true)
    expect(files.has('chats/2026-03-05-other.md')).toBe(true)
  })
})
