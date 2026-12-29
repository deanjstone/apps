// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'

// The model loads in a worker, so how many workers exist is how many times it was loaded.
const fake = vi.hoisted(() => {
  const workers: FakeWorker[] = []
  class FakeWorker {
    posted: Array<{ type: string; id?: string; model?: string }> = []
    private listener: (event: { data: unknown }) => void = () => {}
    constructor() {
      workers.push(this)
    }
    addEventListener(_type: string, listener: (event: { data: unknown }) => void) {
      this.listener = listener
    }
    postMessage(message: { type: string; id?: string; model?: string }) {
      this.posted.push(message)
    }
    terminate() {}
    emit(data: unknown) {
      this.listener({ data })
    }
  }
  return { workers, FakeWorker }
})

vi.mock('../workers/embed.worker?worker', () => ({ default: fake.FakeWorker }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('./db-client', () => ({ db: { getChatCount: vi.fn(async () => 0), getSources: vi.fn(async () => []) } }))
vi.mock('./sync', () => ({ sync: vi.fn(async () => {}) }))
vi.mock('./live-notes', () => ({ listLiveNotes: vi.fn(async () => []) }))
vi.mock('./live-notes-run', () => ({ RUN_NOW_AVAILABLE: false, RUN_NOW_UNAVAILABLE_REASON: '', runLiveNoteNow: vi.fn() }))

const SESSION = { user: { id: 'user-1', email: 'owner@example.com' } } as Session

const loadClient = async () => (await import('./embed-client')).embedClient

async function renderModule(path: string) {
  const { default: KnowledgeModule } = await import('../index')
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/knowledge/*" element={<KnowledgeModule apiBase="/api/knowledge" session={SESSION} />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.resetModules()
  fake.workers.length = 0
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('embedClient lazy start', () => {
  it('creates no worker on import', async () => {
    await loadClient()
    expect(fake.workers).toHaveLength(0)
  })

  it('creates no worker when Live notes opens', async () => {
    await renderModule('/knowledge/live-notes')
    expect(await screen.findByText(/No live notes yet/)).toBeInTheDocument()
    expect(fake.workers).toHaveLength(0)
  })

  it('creates the worker when the search page mounts', async () => {
    await renderModule('/knowledge')
    expect(await screen.findByRole('heading', { level: 1, name: 'Search' })).toBeInTheDocument()
    expect(fake.workers).toHaveLength(1)
    expect(fake.workers[0]!.posted).toEqual([{ type: 'init', model: 'Xenova/nomic-embed-text-v1' }])
  })

  it.each([
    ['embed', 'embed_result', { embedding: [1, 2] }, [1, 2]],
    ['nerEntities', 'ner_result', { entities: [] }, []],
  ] as const)('%s() starts the client and resolves', async (method, type, payload, expected) => {
    const client = await loadClient()
    const result = client[method]('hello')
    const worker = fake.workers[0]!
    worker.emit({ type: 'ready' })
    await vi.waitFor(() => expect(worker.posted).toHaveLength(2))
    worker.emit({ type, id: worker.posted[1]!.id, ...payload })
    await expect(result).resolves.toEqual(expected)
  })

  it('rejects the search when the model fails to start, and a retry starts a new worker', async () => {
    const client = await loadClient()
    const failed = client.embed('a')
    fake.workers[0]!.emit({ type: 'error', id: 'init', error: 'Load failed' })
    await expect(failed).rejects.toThrow('Load failed')

    const retry = client.embed('b')
    expect(fake.workers).toHaveLength(2)
    const retryWorker = fake.workers[1]!
    retryWorker.emit({ type: 'ready' })
    await vi.waitFor(() => expect(retryWorker.posted).toHaveLength(2))
    retryWorker.emit({ type: 'embed_result', id: retryWorker.posted[1]!.id, embedding: [3] })
    await expect(retry).resolves.toEqual([3])
  })

  it('creates one worker however often it is started', async () => {
    const client = await loadClient()
    client.start()
    client.start()
    void client.embed('a')
    void client.embed('b')
    expect(fake.workers).toHaveLength(1)
    expect(fake.workers[0]!.posted.filter((message) => message.type === 'init')).toHaveLength(1)
  })

  it('loads the model chosen in Settings', async () => {
    localStorage.setItem('knowledge:embedModel', 'Xenova/all-MiniLM-L6-v2')
    const client = await loadClient()
    client.start()
    expect(fake.workers[0]!.posted).toEqual([{ type: 'init', model: 'Xenova/all-MiniLM-L6-v2' }])
  })

  it('shows the download banner when the model starts after the layout mounted', async () => {
    const client = await loadClient()
    await renderModule('/knowledge/live-notes')
    expect(screen.queryByText('Downloading AI model…')).not.toBeInTheDocument()

    act(() => {
      client.start()
      fake.workers[0]!.emit({ type: 'progress', name: 'onnx/model.onnx', loaded: 25, total: 100 })
    })

    expect(client.latestProgress).toEqual({ name: 'onnx/model.onnx', loaded: 25, total: 100 })
    expect(screen.getByText('Downloading AI model…')).toBeInTheDocument()
    expect(screen.getByText('25%')).toBeInTheDocument()
  })
})
