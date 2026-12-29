// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import LiveNoteDetail from './LiveNoteDetail'
import * as api from '../lib/live-notes'
import * as run from '../lib/live-notes-run'
import type { LiveNote } from '../lib/live-notes'

const runState = vi.hoisted(() => ({ available: false }))

vi.mock('../lib/live-notes-run', () => ({
  get RUN_NOW_AVAILABLE() {
    return runState.available
  },
  RUN_NOW_UNAVAILABLE_REASON: 'Run now needs agent-engine, and VITE_AGENT_ENGINE_URL is not set for this build.',
  runLiveNoteNow: vi.fn(),
}))

vi.mock('../lib/live-notes', () => ({
  getLiveNote: vi.fn(),
  updateLiveNote: vi.fn(),
  pauseLiveNote: vi.fn(),
  resumeLiveNote: vi.fn(),
  deleteLiveNote: vi.fn(),
}))

const RAW_ERROR = 'agent-engine tick: LiveNoteRefreshExecutor timed out after 120s composing objective against 4,812 chunks'

function note(overrides: Partial<LiveNote> = {}): LiveNote {
  return {
    id: 'n1',
    title: 'Sample ideas',
    objective: 'Collect every Sample Buddy idea',
    body: '- Projection chart',
    intervalMinutes: 720,
    isActive: true,
    lastRunAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    consecutiveFailures: 0,
    lastError: null,
    lastErrorAt: null,
    pauseReason: null,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
    ...overrides,
  }
}

const AUTO_PAUSED = note({
  isActive: false,
  pauseReason: 'auto-failure',
  consecutiveFailures: 3,
  lastError: RAW_ERROR,
  lastErrorAt: new Date(Date.now() - 3_600_000).toISOString(),
})

function renderDetail(id = 'n1') {
  return render(
    <MemoryRouter initialEntries={[`/live-notes/${id}`]}>
      <Routes>
        <Route path="/live-notes/:id" element={<LiveNoteDetail />} />
        <Route path="/live-notes" element={<p>list page</p>} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  runState.available = false
  vi.mocked(run.runLiveNoteNow).mockReset().mockResolvedValue(undefined)
  vi.mocked(api.getLiveNote).mockReset().mockResolvedValue(note())
  vi.mocked(api.updateLiveNote).mockReset()
  vi.mocked(api.pauseLiveNote).mockReset()
  vi.mocked(api.resumeLiveNote).mockReset()
  vi.mocked(api.deleteLiveNote).mockReset()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('LiveNoteDetail', () => {
  it('shows the objective, last-run status, cadence and body', async () => {
    renderDetail()

    expect(await screen.findByRole('heading', { name: 'Sample ideas' })).toBeInTheDocument()
    expect(screen.getByText('Collect every Sample Buddy idea')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(screen.getByText(/every 12h · last run 2h ago/)).toBeInTheDocument()
    expect(screen.getByText('- Projection chart')).toBeInTheDocument()
  })

  it('says the body fills in after the first run when it is empty', async () => {
    vi.mocked(api.getLiveNote).mockResolvedValue(note({ body: '', lastRunAt: null }))
    renderDetail()

    expect(await screen.findByText(/fills in after the first run/)).toBeInTheDocument()
    expect(screen.getByText('Waiting for first run')).toBeInTheDocument()
  })

  it('says when the note does not exist', async () => {
    vi.mocked(api.getLiveNote).mockResolvedValue(null)
    renderDetail('missing')

    expect(await screen.findByText('Note not found.')).toBeInTheDocument()
  })

  it('shows the load error', async () => {
    vi.mocked(api.getLiveNote).mockRejectedValue(new Error('offline'))
    renderDetail()

    expect(await screen.findByText('offline')).toBeInTheDocument()
  })

  describe('an auto-paused note', () => {
    beforeEach(() => {
      vi.mocked(api.getLiveNote).mockResolvedValue(AUTO_PAUSED)
    })

    it('shows the auto-pause status with a friendly error line and the raw error expandable underneath', async () => {
      renderDetail()

      expect(await screen.findByText('Auto-paused')).toBeInTheDocument()
      expect(screen.getByText('Auto-paused after 3 failed runs')).toBeInTheDocument()
      expect(screen.getByText('The last run took too long and was stopped.')).toBeInTheDocument()

      const raw = screen.getByText(RAW_ERROR)
      expect(raw.closest('details')).not.toHaveAttribute('open')
      await userEvent.click(screen.getByText('Show raw error'))
      expect(raw.closest('details')).toHaveAttribute('open')
    })

    it('resumes with the failure streak cleared and offers run now, disabled with the reason', async () => {
      vi.mocked(api.resumeLiveNote).mockResolvedValue(note({ lastError: RAW_ERROR }))
      renderDetail()

      const runNow = await screen.findByRole('button', { name: 'Run now' })
      expect(runNow).toBeDisabled()
      expect(runNow.parentElement).toHaveAttribute('title', expect.stringMatching(/agent-engine/))

      await userEvent.click(screen.getByRole('button', { name: 'Resume' }))

      expect(api.resumeLiveNote).toHaveBeenCalledWith('n1')
      expect(await screen.findByText('Active')).toBeInTheDocument()
      expect(screen.queryByText('Auto-paused after 3 failed runs')).not.toBeInTheDocument()
    })
  })

  describe('run now, with agent-engine configured', () => {
    beforeEach(() => {
      runState.available = true
    })

    it('runs the note, then reloads it so the new body shows', async () => {
      vi.mocked(api.getLiveNote)
        .mockResolvedValueOnce(note({ body: 'old body' }))
        .mockResolvedValueOnce(note({ body: 'fresh body' }))
      renderDetail()

      const runNow = await screen.findByRole('button', { name: 'Run now' })
      expect(runNow).toBeEnabled()
      expect(screen.getByText('old body')).toBeInTheDocument()

      await userEvent.click(runNow)

      expect(run.runLiveNoteNow).toHaveBeenCalledWith('n1')
      expect(await screen.findByText('fresh body')).toBeInTheDocument()
      expect(screen.queryByText('old body')).not.toBeInTheDocument()
    })

    it('shows the failure and still reloads the note, which now carries the recorded error', async () => {
      vi.mocked(run.runLiveNoteNow).mockRejectedValue(new Error('The run failed: ClaudeAdapter timeout.'))
      vi.mocked(api.getLiveNote)
        .mockResolvedValueOnce(note())
        .mockResolvedValueOnce(note({ consecutiveFailures: 1, lastError: 'ClaudeAdapter timeout', lastErrorAt: new Date().toISOString() }))
      renderDetail()

      await userEvent.click(await screen.findByRole('button', { name: 'Run now' }))

      expect(await screen.findByText('The run failed: ClaudeAdapter timeout.')).toBeInTheDocument()
      expect(await screen.findByText('Failing')).toBeInTheDocument()
    })

    it('keeps the button disabled while the run is going', async () => {
      let finish: () => void = () => undefined
      vi.mocked(run.runLiveNoteNow).mockReturnValue(new Promise<void>((resolve) => { finish = resolve }))
      renderDetail()

      const runNow = await screen.findByRole('button', { name: 'Run now' })
      await userEvent.click(runNow)
      expect(runNow).toBeDisabled()

      finish()
      await vi.waitFor(() => expect(runNow).toBeEnabled())
    })
  })

  it('shows a failing note with its position in the streak', async () => {
    vi.mocked(api.getLiveNote).mockResolvedValue(
      note({ consecutiveFailures: 1, lastError: 'Model returned an empty body; previous body kept.', lastErrorAt: new Date().toISOString() }),
    )
    renderDetail()

    expect(await screen.findByText('Failing')).toBeInTheDocument()
    expect(screen.getByText('Last run failed (1 of 3 before auto-pause)')).toBeInTheDocument()
    expect(screen.getByText('The model returned nothing, so the previous body was kept.')).toBeInTheDocument()
  })

  it('pauses an active note', async () => {
    vi.mocked(api.pauseLiveNote).mockResolvedValue(note({ isActive: false, pauseReason: 'user' }))
    renderDetail()

    await userEvent.click(await screen.findByRole('button', { name: 'Pause' }))

    expect(api.pauseLiveNote).toHaveBeenCalledWith('n1')
    expect(await screen.findByText('Paused')).toBeInTheDocument()
  })

  it('deletes after confirming and returns to the list', async () => {
    vi.mocked(api.deleteLiveNote).mockResolvedValue(undefined)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderDetail()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))

    expect(api.deleteLiveNote).toHaveBeenCalledWith('n1')
    expect(await screen.findByText('list page')).toBeInTheDocument()
  })

  it('edits the title, objective and cadence', async () => {
    vi.mocked(api.updateLiveNote).mockResolvedValue(note({ title: 'Renamed', objective: 'New objective', intervalMinutes: 60 }))
    renderDetail()

    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const title = screen.getByLabelText('Title')
    expect(title).toHaveValue('Sample ideas')
    expect(screen.getByLabelText('Cadence')).toHaveValue('720')
    await userEvent.clear(title)
    await userEvent.type(title, 'Renamed')
    const objective = screen.getByLabelText('Objective')
    await userEvent.clear(objective)
    await userEvent.type(objective, 'New objective')
    await userEvent.selectOptions(screen.getByLabelText('Cadence'), '60')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(api.updateLiveNote).toHaveBeenCalledWith('n1', { title: 'Renamed', objective: 'New objective', intervalMinutes: 60 })
    expect(await screen.findByRole('heading', { name: 'Renamed' })).toBeInTheDocument()
    expect(screen.getByText('New objective')).toBeInTheDocument()
  })

  it('keeps a cadence outside the presets selectable while editing', async () => {
    vi.mocked(api.getLiveNote).mockResolvedValue(note({ intervalMinutes: 45 }))
    renderDetail()

    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }))

    expect(screen.getByLabelText('Cadence')).toHaveValue('45')
    expect(screen.getByRole('option', { name: 'every 45m' })).toBeInTheDocument()
  })

  it('shows the error when an action fails', async () => {
    vi.mocked(api.pauseLiveNote).mockRejectedValue(new Error('network down'))
    renderDetail()

    await userEvent.click(await screen.findByRole('button', { name: 'Pause' }))

    expect(await screen.findByText('network down')).toBeInTheDocument()
  })
})
