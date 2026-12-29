// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { indexFile } from './indexer'
import { db } from '../lib/db-client'
import { embedClient } from '../lib/embed-client'
import { clearAllIDB, getChatEntities, getClusters, getEntities, getGraphEdges, putGraphEdges } from '../lib/idb'
import { sha256 } from './similarity'
import { buildClusters } from '../graph/louvain'
import type { ChatNode, Chunk, IngestProgress } from '../types'

// Both clients spawn web workers (PGlite, transformers.js) at import time.
vi.mock('../lib/db-client', () => ({
  db: {
    getAllEmbeddings: vi.fn(),
    checkIndexState: vi.fn(),
    getChatIdsWithPrefix: vi.fn(),
    getChatChunks: vi.fn(),
    getChatById: vi.fn(),
    upsertChat: vi.fn(),
    upsertChunks: vi.fn(),
    updateIndexState: vi.fn(),
  },
}))
vi.mock('../lib/embed-client', () => ({
  embedClient: { embed: vi.fn(), nerEntities: vi.fn() },
}))

// Real clustering by default; individual tests make it throw.
vi.mock('../graph/louvain', async importOriginal => {
  const actual = await importOriginal<typeof import('../graph/louvain')>()
  return { ...actual, buildClusters: vi.fn(actual.buildClusters) }
})

const dbMock = vi.mocked(db)
const buildClustersMock = vi.mocked(buildClusters)
const embedMock = vi.mocked(embedClient)

// Chats about gardening embed one way, everything else another, so similarity edges are predictable.
const embedFor = (text: string) => (/garden/i.test(text) ? [1, 0, 0] : [0, 1, 0])

function claudeExport(...conversations: Array<{ uuid: string; name: string; messages: Array<[string, string]> }>) {
  return JSON.stringify(
    conversations.map(c => ({
      uuid: c.uuid,
      name: c.name,
      created_at: '2026-05-01T00:00:00.000Z',
      chat_messages: c.messages.map(([sender, text], i) => ({ uuid: `${c.uuid}-${i}`, sender, text, created_at: '' })),
    })),
  )
}

const GARDEN = { uuid: 'g1', name: 'Garden', messages: [['human', 'garden beds?'], ['assistant', 'Raised garden beds.']] as Array<[string, string]> }
const GARDEN_2 = { uuid: 'g2', name: 'More garden', messages: [['human', 'garden pests?'], ['assistant', 'Garden netting.']] as Array<[string, string]> }
const CODE = { uuid: 'c1', name: 'Code', messages: [['human', 'typescript?'], ['assistant', 'Use strict mode.']] as Array<[string, string]> }

beforeEach(async () => {
  vi.clearAllMocks()
  localStorage.clear()
  await clearAllIDB()
  dbMock.getAllEmbeddings.mockResolvedValue([])
  dbMock.checkIndexState.mockResolvedValue(false)
  dbMock.getChatIdsWithPrefix.mockResolvedValue([])
  dbMock.getChatChunks.mockResolvedValue([])
  dbMock.getChatById.mockResolvedValue(null)
  dbMock.upsertChat.mockResolvedValue(undefined)
  dbMock.upsertChunks.mockResolvedValue(undefined)
  dbMock.updateIndexState.mockResolvedValue(undefined)
  embedMock.embed.mockImplementation(async (text: string) => embedFor(text))
  embedMock.nerEntities.mockResolvedValue([])
})

describe('indexFile', () => {
  it('ignores a file in an unknown format without reporting progress', async () => {
    const onProgress = vi.fn()
    expect(await indexFile('notes.txt', 'Human: hi', onProgress)).toEqual({ indexed: 0, skipped: 0 })
    expect(onProgress).not.toHaveBeenCalled()
    expect(dbMock.getAllEmbeddings).not.toHaveBeenCalled()
  })

  it('indexes a Claude markdown chat: embeds summary and chunks, stores them and reports each stage', async () => {
    const progress: IngestProgress[] = []
    const content = '# Garden plan\nHuman: what to plant?\nAssistant: Tomatoes in the garden.'

    const result = await indexFile('2026-05-01 - garden.md', content, p => progress.push(p))

    expect(result).toEqual({ indexed: 1, skipped: 0 })
    expect(progress.map(p => p.stage)).toEqual(['parse', 'chunk', 'embed', 'ner', 'store', 'edges', 'done'])
    expect(progress[0]).toEqual({ stage: 'parse', chatIndex: 0, chatTotal: 0, label: '2026-05-01 - garden.md' })
    expect(progress.at(-1)).toEqual({ stage: 'done', chatIndex: 1, chatTotal: 1, label: '1 indexed, 0 skipped' })

    const node = dbMock.upsertChat.mock.calls[0][0] as ChatNode
    expect(node).toMatchObject({ id: expect.stringMatching(/^claude:2026-05-01:garden-plan:[0-9a-f]{8}$/), summary: 'Tomatoes in the garden.', embedding: [1, 0, 0] })
    const chatId = node.id
    expect(embedMock.embed.mock.calls.map(c => c[0])).toEqual([
      'Tomatoes in the garden.',
      'Human: what to plant?\n\nAssistant: Tomatoes in the garden.',
    ])
    const chunks = dbMock.upsertChunks.mock.calls[0][0] as Chunk[]
    expect(chunks).toEqual([
      {
        id: `${chatId}:chunk:0`,
        chatId,
        chunkIndex: 0,
        text: 'Human: what to plant?\n\nAssistant: Tomatoes in the garden.',
        embedding: [1, 0, 0],
      },
    ])
    expect(dbMock.updateIndexState).toHaveBeenCalledWith(
      chatId,
      await sha256('what to plant?\nTomatoes in the garden.'),
    )
    expect(embedMock.nerEntities).toHaveBeenCalledWith('what to plant?\nTomatoes in the garden.')
    expect(localStorage.getItem('knowledge_chats_since_cluster')).toBe('1')
  })

  it('links similar chats within a file and to existing embeddings, but not dissimilar ones', async () => {
    dbMock.getAllEmbeddings.mockResolvedValue([{ id: 'old-garden', source: 'claude', embedding: [1, 0, 0] }])

    const result = await indexFile('export.json', claudeExport(GARDEN, CODE, GARDEN_2), () => {})

    expect(result).toEqual({ indexed: 3, skipped: 0 })
    const edges = await getGraphEdges()
    expect(edges.map(e => `${e.fromId}->${e.toId}`).sort()).toEqual(['g1->old-garden', 'g2->g1', 'g2->old-garden'])
    expect(edges.every(e => e.edgeType === 'similar' && e.weight === 1)).toBe(true)
  })

  it('skips chats with no messages and chats whose content hash is already indexed', async () => {
    dbMock.checkIndexState.mockImplementation(async (id: string) => id === 'c1')
    const empty = { uuid: 'e1', name: 'Empty', messages: [] }

    const result = await indexFile('export.json', claudeExport(empty, CODE, GARDEN), () => {})

    expect(result).toEqual({ indexed: 1, skipped: 2 })
    expect(dbMock.checkIndexState).toHaveBeenCalledWith('c1', await sha256('typescript?\nUse strict mode.'))
    expect(dbMock.upsertChat.mock.calls.map(c => (c[0] as ChatNode).id)).toEqual(['g1'])
  })

  it('skips a markdown chat already stored under its pre-digest id with the same content', async () => {
    const content = '# Garden\n\nHuman: garden beds?\n\nAssistant: Raised garden beds.'
    const hash = await sha256('garden beds?\nRaised garden beds.')
    dbMock.checkIndexState.mockImplementation(async (id: string, contentHash: string) =>
      id === 'claude:2026-05-01:garden' && contentHash === hash,
    )

    const result = await indexFile('2026-05-01 - garden.md', content, () => {})

    expect(result).toEqual({ indexed: 0, skipped: 1 })
    expect(dbMock.upsertChat).not.toHaveBeenCalled()
  })

  it('parses ChatGPT JSON, falling back to the opening text when there is no assistant reply', async () => {
    const conversation = {
      id: 'gpt-1',
      title: 'Question only',
      create_time: 1_767_225_600,
      mapping: {
        root: { id: 'root', message: null, parent: null, children: ['u'] },
        u: { id: 'u', message: { author: { role: 'user' }, content: { content_type: 'text', parts: ['garden?'] }, create_time: null }, parent: 'root', children: [] },
      },
    }

    expect(await indexFile('conversations.json', JSON.stringify([conversation]), () => {})).toEqual({ indexed: 1, skipped: 0 })
    // The parser sets the title as the summary, so the summary embed never falls back to the text.
    expect(embedMock.embed.mock.calls[0][0]).toBe('Question only')
  })

  it('stores entities deduplicated case-insensitively, keeping the first label seen', async () => {
    embedMock.nerEntities.mockResolvedValue([
      { id: 'e-react', label: 'React', type: 'TECH', aliases: [] },
      { id: 'e-react-2', label: 'react', type: 'TECH', aliases: [] },
      { id: 'e-vite', label: 'Vite', type: 'TECH', aliases: [] },
    ])

    await indexFile('export.json', claudeExport(CODE), () => {})

    expect((await getEntities()).map(e => e.id).sort()).toEqual(['e-react', 'e-vite'])
    expect(await getChatEntities()).toEqual([{ chatId: 'c1', entityIds: ['e-react', 'e-vite'] }])
  })

  it('carries on without entities when NER fails', async () => {
    embedMock.nerEntities.mockRejectedValue(new Error('model failed to load'))

    expect(await indexFile('export.json', claudeExport(CODE), () => {})).toEqual({ indexed: 1, skipped: 0 })
    expect(await getEntities()).toEqual([])
    expect(await getChatEntities()).toEqual([])
  })

  it('reclusters at the 50-chat threshold, labels clusters by entity and resets the counter', async () => {
    localStorage.setItem('knowledge_chats_since_cluster', '48')
    embedMock.nerEntities.mockResolvedValue([{ id: 'e-soil', label: 'Soil', type: 'MISC', aliases: [] }])
    const progress: IngestProgress[] = []

    await indexFile('export.json', claudeExport(GARDEN, GARDEN_2), p => progress.push(p))

    expect(progress.map(p => p.stage).slice(-2)).toEqual(['cluster', 'done'])
    expect(progress.at(-2)).toEqual({ stage: 'cluster', chatIndex: 2, chatTotal: 2, label: 'Running Louvain clustering…' })
    const clusters = await getClusters()
    expect(clusters).toHaveLength(1)
    expect(clusters[0]).toMatchObject({ label: 'Soil' })
    expect([...clusters[0].chatIds].sort()).toEqual(['g1', 'g2'])
    expect(localStorage.getItem('knowledge_chats_since_cluster')).toBe('0')
  })

  it('leaves the counter alone when clustering finds no clusters', async () => {
    localStorage.setItem('knowledge_chats_since_cluster', '49')

    await indexFile('export.json', claudeExport(CODE), () => {})

    expect(await getClusters()).toEqual([])
    expect(localStorage.getItem('knowledge_chats_since_cluster')).toBe('50')
  })

  it('reclusters when a chat has edges both ways, writes clusters and resets the counter', async () => {
    localStorage.setItem('knowledge_chats_since_cluster', '49')
    await putGraphEdges('c1', [{ fromId: 'c1', toId: 'g1', edgeType: 'similar', weight: 0.9 }])
    await putGraphEdges('g1', [{ fromId: 'g1', toId: 'c1', edgeType: 'similar', weight: 0.9 }])
    const progress: IngestProgress[] = []

    expect(await indexFile('export.json', claudeExport(GARDEN_2), p => progress.push(p))).toEqual({ indexed: 1, skipped: 0 })

    expect(progress.map(p => p.stage).slice(-2)).toEqual(['cluster', 'done'])
    const clusters = await getClusters()
    expect(clusters).toHaveLength(1)
    expect([...clusters[0].chatIds].sort()).toEqual(['c1', 'g1'])
    expect(localStorage.getItem('knowledge_chats_since_cluster')).toBe('0')
  })

  it('warns with context and still completes ingest when clustering fails', async () => {
    localStorage.setItem('knowledge_chats_since_cluster', '49')
    const failure = new Error('louvain exploded')
    buildClustersMock.mockImplementationOnce(() => { throw failure })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const progress: IngestProgress[] = []

    expect(await indexFile('export.json', claudeExport(GARDEN), p => progress.push(p))).toEqual({ indexed: 1, skipped: 0 })

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('clustering failed'), failure)
    expect(progress.at(-1)).toMatchObject({ stage: 'done' })
    expect(await getClusters()).toEqual([])
    expect(localStorage.getItem('knowledge_chats_since_cluster')).toBe('50')
    warn.mockRestore()
  })

  it('propagates a storage failure to the caller', async () => {
    dbMock.upsertChat.mockRejectedValue(new Error('disk full'))
    await expect(indexFile('export.json', claudeExport(CODE), () => {})).rejects.toThrow('disk full')
  })

  describe('re-importing Claude markdown chats', () => {
    function useStatefulStore() {
      const chats = new Map<string, ChatNode>()
      const chunks = new Map<string, Chunk>()
      const indexState = new Map<string, string>()

      dbMock.getAllEmbeddings.mockImplementation(async () =>
        [...chats.values()]
          .filter((c): c is ChatNode & { embedding: number[] } => Array.isArray(c.embedding))
          .map(c => ({ id: c.id, source: c.source, embedding: c.embedding })),
      )
      dbMock.checkIndexState.mockImplementation(async (id: string, hash: string) => indexState.get(id) === hash)
      dbMock.getChatIdsWithPrefix.mockImplementation(async (prefix: string) =>
        [...chats.keys()].filter(id => id === prefix || id.startsWith(`${prefix}:`)).sort(),
      )
      dbMock.getChatChunks.mockImplementation(async (chatId: string) =>
        [...chunks.values()].filter(c => c.chatId === chatId).sort((a, b) => a.chunkIndex - b.chunkIndex),
      )
      dbMock.getChatById.mockImplementation(async (id: string) => chats.get(id) ?? null)
      dbMock.upsertChat.mockImplementation(async (chat: ChatNode) => { chats.set(chat.id, chat) })
      dbMock.upsertChunks.mockImplementation(async (newChunks: Chunk[]) => {
        for (const chunk of newChunks) chunks.set(chunk.id, chunk)
      })
      dbMock.updateIndexState.mockImplementation(async (id: string, hash: string) => { indexState.set(id, hash) })

      return { chats, chunks, indexState }
    }

    it('updates the stored chat in place when a Claude markdown chat grows', async () => {
      const { chats, chunks } = useStatefulStore()
      const initial = '# Garden\n\nHuman: beds?\n\nAssistant: raised.'
      const grown = `${initial}\n\nHuman: wood?\n\nAssistant: cedar.`

      expect(await indexFile('2026-05-01 - Garden.md', initial, () => {})).toEqual({ indexed: 1, skipped: 0 })
      expect(await indexFile('2026-05-01 - Garden.md', grown, () => {})).toEqual({ indexed: 1, skipped: 0 })

      expect(chats.size).toBe(1)
      const [stored] = [...chats.values()]
      const storedChunks = [...chunks.values()].filter(c => c.chatId === stored.id)
      expect(storedChunks.map(c => c.text).join('\n\n')).toContain('Assistant: cedar.')

      // Re-importing the grown file unchanged is skipped.
      expect(await indexFile('2026-05-01 - Garden.md', grown, () => {})).toEqual({ indexed: 0, skipped: 1 })
      expect(chats.size).toBe(1)
    })

    it('updates a chat stored under its legacyId in place when it grows', async () => {
      const { chats, chunks, indexState } = useStatefulStore()
      const legacyId = 'claude:2026-05-01:garden'
      chats.set(legacyId, {
        id: legacyId,
        title: 'Garden',
        date: '2026-05-01',
        source: 'claude',
        summary: 'raised.',
        tags: [],
        embedding: [1, 0, 0],
      })
      chunks.set(`${legacyId}:chunk:0`, {
        id: `${legacyId}:chunk:0`,
        chatId: legacyId,
        chunkIndex: 0,
        text: 'Human: beds?\n\nAssistant: raised.',
        embedding: [1, 0, 0],
      })
      indexState.set(legacyId, await sha256('beds?\nraised.'))

      const grown = '# Garden\n\nHuman: beds?\n\nAssistant: raised.\n\nHuman: wood?\n\nAssistant: cedar.'
      expect(await indexFile('2026-05-01 - Garden.md', grown, () => {})).toEqual({ indexed: 1, skipped: 0 })

      expect(chats.size).toBe(1)
      expect([...chats.keys()]).toEqual([legacyId])
      expect(chunks.get(`${legacyId}:chunk:0`)?.text).toContain('Assistant: cedar.')

      // Re-importing the grown file unchanged is skipped.
      expect(await indexFile('2026-05-01 - Garden.md', grown, () => {})).toEqual({ indexed: 0, skipped: 1 })
    })

    it('keeps both chats when a legacyId chat exists and a different chat shares its date and title', async () => {
      const { chats, chunks, indexState } = useStatefulStore()
      const legacyId = 'claude:2026-05-01:garden'
      chats.set(legacyId, {
        id: legacyId,
        title: 'Garden',
        date: '2026-05-01',
        source: 'claude',
        summary: 'raised.',
        tags: [],
        embedding: [1, 0, 0],
      })
      chunks.set(`${legacyId}:chunk:0`, {
        id: `${legacyId}:chunk:0`,
        chatId: legacyId,
        chunkIndex: 0,
        text: 'Human: beds?\n\nAssistant: raised.',
        embedding: [1, 0, 0],
      })
      indexState.set(legacyId, await sha256('beds?\nraised.'))

      const other = '# Garden\n\nHuman: paths?\n\nAssistant: gravel.'
      expect(await indexFile('2026-05-01 - Garden.md', other, () => {})).toEqual({ indexed: 1, skipped: 0 })

      expect(chats.size).toBe(2)
      expect(chats.get(legacyId)?.summary).toBe('raised.')
    })

    it('keeps two different chats that share date, title and opening message, and updates each when it grows', async () => {
      const { chats, chunks } = useStatefulStore()
      const first = '# Garden\n\nHuman: Hi\n\nAssistant: Let us plan raised beds.'
      const second = '# Garden\n\nHuman: Hi\n\nAssistant: Let us plan gravel paths.'

      expect(await indexFile('2026-05-01 - Garden.md', first, () => {})).toEqual({ indexed: 1, skipped: 0 })
      expect(await indexFile('2026-05-01 - Garden.md', second, () => {})).toEqual({ indexed: 1, skipped: 0 })
      expect(chats.size).toBe(2)

      // Unchanged re-import of the second chat is skipped.
      expect(await indexFile('2026-05-01 - Garden.md', second, () => {})).toEqual({ indexed: 0, skipped: 1 })
      expect(chats.size).toBe(2)

      // Growing the second chat updates only the second chat in place.
      const secondGrown = `${second}\n\nHuman: Edging?\n\nAssistant: Steel.`
      expect(await indexFile('2026-05-01 - Garden.md', secondGrown, () => {})).toEqual({ indexed: 1, skipped: 0 })
      expect(chats.size).toBe(2)
      const allChunkText = [...chunks.values()].map(c => c.text)
      expect(allChunkText).toEqual(expect.arrayContaining([
        'Human: Hi\n\nAssistant: Let us plan raised beds.',
        expect.stringContaining('Assistant: Steel.'),
      ]))
    })

    it('updates a chat stored under an old full-message digest in place when it grows', async () => {
      const { chats, chunks, indexState } = useStatefulStore()
      const oldDigestId = 'claude:2026-05-01:garden:deadbeef'
      chats.set(oldDigestId, {
        id: oldDigestId,
        title: 'Garden',
        date: '2026-05-01',
        source: 'claude',
        summary: 'raised.',
        tags: [],
        embedding: [1, 0, 0],
      })
      chunks.set(`${oldDigestId}:chunk:0`, {
        id: `${oldDigestId}:chunk:0`,
        chatId: oldDigestId,
        chunkIndex: 0,
        text: 'Human: beds?\n\nAssistant: raised.',
        embedding: [1, 0, 0],
      })
      indexState.set(oldDigestId, await sha256('beds?\nraised.'))

      const initial = '# Garden\n\nHuman: beds?\n\nAssistant: raised.'
      expect(await indexFile('2026-05-01 - Garden.md', initial, () => {})).toEqual({ indexed: 0, skipped: 1 })

      const grown = `${initial}\n\nHuman: wood?\n\nAssistant: cedar.`
      expect(await indexFile('2026-05-01 - Garden.md', grown, () => {})).toEqual({ indexed: 1, skipped: 0 })
      expect(chats.size).toBe(1)
      expect([...chats.keys()]).toEqual([oldDigestId])
      expect(chunks.get(`${oldDigestId}:chunk:0`)?.text).toContain('Assistant: cedar.')
    })

    it('matches a synced legacyId chat without local chunks by summary, without overwriting a different chat', async () => {
      const { chats } = useStatefulStore()
      const legacyId = 'claude:2026-05-01:garden'
      chats.set(legacyId, {
        id: legacyId,
        title: 'Garden',
        date: '2026-05-01',
        source: 'claude',
        summary: 'raised.',
        tags: [],
        embedding: [1, 0, 0],
      })

      const different = '# Garden\n\nHuman: paths?\n\nAssistant: gravel.'
      expect(await indexFile('2026-05-01 - Garden.md', different, () => {})).toEqual({ indexed: 1, skipped: 0 })
      expect(chats.size).toBe(2)

      const grownLegacy = '# Garden\n\nHuman: beds?\n\nAssistant: raised.\n\nHuman: wood?\n\nAssistant: cedar.'
      expect(await indexFile('2026-05-01 - Garden.md', grownLegacy, () => {})).toEqual({ indexed: 1, skipped: 0 })
      expect(chats.size).toBe(2)
    })
  })
})
