// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ChatDetail from './ChatDetail'
import { db } from '../lib/db-client'
import type { ChatNode, Chunk } from '../types'

vi.mock('../lib/db-client', () => ({
  db: { getChatById: vi.fn(), getChatChunks: vi.fn() },
}))
vi.mock('../lib/idb', () => ({
  getChatEntityIds: vi.fn().mockResolvedValue([]),
  getEntitiesByIds: vi.fn().mockResolvedValue([]),
}))
vi.mock('../components/RelatedPanel', () => ({ default: () => null }))

function node(overrides: Partial<ChatNode>): ChatNode {
  return {
    id: 'node-1',
    title: 'A title',
    date: '2026-10-12',
    source: 'claude',
    summary: 'A summary',
    tags: [],
    ...overrides,
  } as ChatNode
}

function renderDetail(chat: ChatNode, chunks: Chunk[]) {
  vi.mocked(db.getChatById).mockResolvedValue(chat)
  vi.mocked(db.getChatChunks).mockResolvedValue(chunks)
  render(
    <MemoryRouter initialEntries={[`/chat/${chat.id}`]}>
      <Routes>
        <Route path="/chat/:id" element={<ChatDetail />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ChatDetail body', () => {
  beforeEach(() => {
    vi.mocked(db.getChatById).mockReset()
    vi.mocked(db.getChatChunks).mockReset()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders a memory node chunk, which carries no role prefix, as its body', async () => {
    const body = 'Always squash-merge.\n\nBranch names use feature/ prefixes.'
    renderDetail(
      node({ id: 'memory:pref_merge', source: 'memory', summary: 'Always squash-merge.' }),
      [{ id: 'memory:pref_merge:0', chatId: 'memory:pref_merge', chunkIndex: 0, text: body }],
    )

    expect(await screen.findByText(/Branch names use feature\/ prefixes\./)).toBeInTheDocument()
    expect(screen.queryByText('No conversation content indexed.')).not.toBeInTheDocument()
  })

  it('still renders chat chunks as role-labelled messages', async () => {
    renderDetail(
      node({}),
      [{ id: 'node-1:chunk:0', chatId: 'node-1', chunkIndex: 0, text: 'Human: hello there\n\nAssistant: hi back' }],
    )

    expect(await screen.findByText('hello there')).toBeInTheDocument()
    expect(screen.getByText('hi back')).toBeInTheDocument()
    expect(screen.getByText('You')).toBeInTheDocument()
  })

  it('says nothing is indexed for a chat with no chunks', async () => {
    renderDetail(node({}), [])
    expect(await screen.findByText('No conversation content indexed.')).toBeInTheDocument()
  })
})
