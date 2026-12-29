// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import LiveNotesPage from './LiveNotesPage'
import * as api from '../lib/live-notes'
import * as run from '../lib/live-notes-run'
import type { LiveNote } from '../lib/live-notes'

// Availability follows the build's VITE_AGENT_ENGINE_URL, which CI sets, so each test picks it.
const runState = vi.hoisted(() => ({ available: false }))

vi.mock('../lib/live-notes-run', () => ({
  get RUN_NOW_AVAILABLE() {
    return runState.available
  },
  RUN_NOW_UNAVAILABLE_REASON: 'Run now needs agent-engine, and VITE_AGENT_ENGINE_URL is not set for this build.',
  runLiveNoteNow: vi.fn(),
}))

vi.mock('../lib/live-notes', () => ({
  listLiveNotes: vi.fn(),
  createLiveNote: vi.fn(),
  pauseLiveNote: vi.fn(),
  resumeLiveNote: vi.fn(),
  deleteLiveNote: vi.fn(),
}))

function note(overrides: Partial<LiveNote> = {}): LiveNote {
  return {
    id: 'n1',
    title: 'Open threads',
    objective: 'Track unresolved questions about the memory system',
    body: '',
    intervalMinutes: 1440,
    isActive: true,
    lastRunAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    consecutiveFailures: 0,
    lastError: null,
    lastErrorAt: null,
    pauseReason: null,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
    ...overrides,
  }
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/live-notes']}>
      <Routes>
        <Route path="/live-notes" element={<LiveNotesPage />} />
        <Route path="/live-notes/:id" element={<p>detail page</p>} />
        <Route path="/" element={<p>search page</p>} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  runState.available = false
  vi.mocked(run.runLiveNoteNow).mockReset().mockResolvedValue(undefined)
  vi.mocked(api.listLiveNotes).mockReset().mockResolvedValue([])
  vi.mocked(api.createLiveNote).mockReset()
  vi.mocked(api.pauseLiveNote).mockReset()
  vi.mocked(api.resumeLiveNote).mockReset()
  vi.mocked(api.deleteLiveNote).mockReset()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('LiveNotesPage list', () => {
  it('shows each note with its title, objective, status badge and cadence', async () => {
    vi.mocked(api.listLiveNotes).mockResolvedValue([
      note(),
      note({ id: 'n2', title: 'Hardware', isActive: false, pauseReason: 'auto-failure', consecutiveFailures: 3 }),
      note({ id: 'n3', title: 'Fresh', lastRunAt: null }),
    ])
    renderPage()

    const row = (await screen.findByRole('link', { name: 'Open threads' })).closest('[data-slot="card-list-item"]') as HTMLElement
    expect(row.querySelectorAll('[data-slot="card-list-item-row"]')).toHaveLength(2)
    expect(screen.getByRole('heading', { name: /^Live notes\s*3$/ })).toBeInTheDocument()
    expect(within(row).getByText('Track unresolved questions about the memory system')).toBeInTheDocument()
    expect(within(row).getByText('Active')).toBeInTheDocument()
    expect(within(row).getByText(/every day · last run 3h ago/)).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: 'Hardware' }).closest('[data-slot="card-list-item"]') as HTMLElement).getByText('Auto-paused')).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: 'Fresh' }).closest('[data-slot="card-list-item"]') as HTMLElement).getByText('Waiting for first run')).toBeInTheDocument()
  })

  it('links a title to its detail page', async () => {
    vi.mocked(api.listLiveNotes).mockResolvedValue([note()])
    renderPage()

    await userEvent.click(await screen.findByRole('link', { name: 'Open threads' }))

    expect(screen.getByText('detail page')).toBeInTheDocument()
  })

  it('shows an empty state', async () => {
    renderPage()

    expect(await screen.findByText(/No live notes yet/)).toBeInTheDocument()
  })

  it('shows the load error', async () => {
    vi.mocked(api.listLiveNotes).mockRejectedValue(new Error('permission denied'))
    renderPage()

    expect(await screen.findByText('permission denied')).toBeInTheDocument()
  })

  it('pauses an active note and shows it paused', async () => {
    vi.mocked(api.listLiveNotes).mockResolvedValue([note()])
    vi.mocked(api.pauseLiveNote).mockResolvedValue(note({ isActive: false, pauseReason: 'user' }))
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Pause' }))

    expect(api.pauseLiveNote).toHaveBeenCalledWith('n1')
    expect(await screen.findByText('Paused')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument()
  })

  it('resumes an auto-paused note and shows it active again', async () => {
    vi.mocked(api.listLiveNotes).mockResolvedValue([note({ isActive: false, pauseReason: 'auto-failure', consecutiveFailures: 3 })])
    vi.mocked(api.resumeLiveNote).mockResolvedValue(note())
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Resume' }))

    expect(api.resumeLiveNote).toHaveBeenCalledWith('n1')
    expect(await screen.findByText('Active')).toBeInTheDocument()
  })

  it('deletes a note after confirming, and keeps it if the owner declines', async () => {
    vi.mocked(api.listLiveNotes).mockResolvedValue([note()])
    vi.mocked(api.deleteLiveNote).mockResolvedValue(undefined)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    expect(api.deleteLiveNote).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Open threads' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(confirm).toHaveBeenCalledWith('Delete "Open threads"?')
    expect(api.deleteLiveNote).toHaveBeenCalledWith('n1')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Open threads' })).not.toBeInTheDocument())
  })

  it('shows the error when a row action fails and keeps the row', async () => {
    vi.mocked(api.listLiveNotes).mockResolvedValue([note()])
    vi.mocked(api.pauseLiveNote).mockRejectedValue(new Error('network down'))
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Pause' }))

    expect(await screen.findByText('network down')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
  })
})

describe('LiveNotesPage create form', () => {
  async function openForm() {
    renderPage()
    await screen.findByText(/No live notes yet/)
    await userEvent.click(screen.getByRole('button', { name: 'New note' }))
  }

  it('derives an editable title from the objective', async () => {
    await openForm()
    const title = screen.getByLabelText('Title')

    await userEvent.type(screen.getByLabelText('Objective'), 'Track every Sample Buddy idea. Group by area.')
    expect(title).toHaveValue('Track every Sample Buddy idea')

    await userEvent.clear(title)
    await userEvent.type(title, 'Sample ideas')
    await userEvent.type(screen.getByLabelText('Objective'), ' More words')
    expect(title).toHaveValue('Sample ideas')
  })

  it('offers the four cadence presets, daily by default', async () => {
    await openForm()
    const cadence = screen.getByLabelText('Cadence')

    expect(within(cadence).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Hourly',
      'Every 12 hours',
      'Daily',
      'Weekly',
    ])
    expect(cadence).toHaveValue('1440')
  })

  it('creates the note and lists it first', async () => {
    vi.mocked(api.createLiveNote).mockResolvedValue(note({ id: 'new', title: 'Weekly digest', lastRunAt: null, intervalMinutes: 10080 }))
    await openForm()

    await userEvent.type(screen.getByLabelText('Objective'), 'Weekly digest of my chats')
    await userEvent.selectOptions(screen.getByLabelText('Cadence'), '10080')
    await userEvent.click(screen.getByRole('button', { name: 'Create note' }))

    expect(api.createLiveNote).toHaveBeenCalledWith({
      title: 'Weekly digest of my chats',
      objective: 'Weekly digest of my chats',
      intervalMinutes: 10080,
    })
    expect(await screen.findByRole('link', { name: 'Weekly digest' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Objective')).not.toBeInTheDocument()
  })

  it('will not create a note without an objective or a title', async () => {
    await openForm()
    const create = screen.getByRole('button', { name: 'Create note' })
    expect(create).toBeDisabled()

    await userEvent.type(screen.getByLabelText('Objective'), 'Something to track')
    expect(create).toBeEnabled()

    await userEvent.clear(screen.getByLabelText('Title'))
    expect(create).toBeDisabled()
  })

  it('offers run now on create, disabled with the reason while agent-engine is not configured', async () => {
    await openForm()

    const runNow = screen.getByRole('checkbox', { name: 'Run now after creating' })
    expect(runNow).toHaveAttribute('aria-disabled', 'true')
    expect(runNow.closest('label')).toHaveAttribute('title', expect.stringMatching(/agent-engine/))
  })

  it('runs the new note right after creating it when run now is ticked', async () => {
    runState.available = true
    vi.mocked(api.createLiveNote).mockResolvedValue(note({ id: 'new', title: 'Weekly digest', lastRunAt: null }))
    await openForm()

    await userEvent.type(screen.getByLabelText('Objective'), 'Weekly digest of my chats')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Run now after creating' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create note' }))

    expect(await screen.findByRole('link', { name: 'Weekly digest' })).toBeInTheDocument()
    expect(run.runLiveNoteNow).toHaveBeenCalledWith('new')
  })

  it('still lists the note when its first run fails', async () => {
    runState.available = true
    vi.mocked(run.runLiveNoteNow).mockRejectedValue(new Error('The run failed: timeout.'))
    vi.mocked(api.createLiveNote).mockResolvedValue(note({ id: 'new', title: 'Weekly digest', lastRunAt: null }))
    await openForm()

    await userEvent.type(screen.getByLabelText('Objective'), 'Weekly digest of my chats')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Run now after creating' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create note' }))

    expect(await screen.findByRole('link', { name: 'Weekly digest' })).toBeInTheDocument()
  })

  it('shows the create error and keeps the form open', async () => {
    vi.mocked(api.createLiveNote).mockRejectedValue(new Error('row-level security'))
    await openForm()

    await userEvent.type(screen.getByLabelText('Objective'), 'Anything')
    await userEvent.click(screen.getByRole('button', { name: 'Create note' }))

    expect(await screen.findByText('row-level security')).toBeInTheDocument()
    expect(screen.getByLabelText('Objective')).toHaveValue('Anything')
  })

  it('closes the form on cancel', async () => {
    await openForm()

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByLabelText('Objective')).not.toBeInTheDocument()
  })
})
