// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { strToU8, zipSync } from 'fflate'
import IngestDropzone from './IngestDropzone'
import { indexFile } from '../ingest/indexer'
import type { IngestProgress } from '../types'

// The indexer drives PGlite and model workers; the dropzone only hands it files.
vi.mock('../ingest/indexer', () => ({ indexFile: vi.fn() }))

const indexFileMock = vi.mocked(indexFile)

const PROMPT = 'Drop export files here, or click to browse'

function fileInput(container: HTMLElement) {
  return container.querySelector('input[type="file"]') as HTMLInputElement
}

function zipFile(name: string, entries: Record<string, string>) {
  const zipped = zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, strToU8(v)])))
  return new File([zipped], name, { type: 'application/zip' })
}

beforeEach(() => {
  indexFileMock.mockReset()
  indexFileMock.mockResolvedValue({ indexed: 1, skipped: 0 })
})

afterEach(() => {
  cleanup()
})

describe('IngestDropzone', () => {
  it('shows the drop prompt and opens the file picker on click', async () => {
    const { container } = render(<IngestDropzone onComplete={vi.fn()} />)
    // Stubbed: a real input.click() bubbles back up to the zone's onClick.
    const click = vi.spyOn(fileInput(container), 'click').mockImplementation(() => {})

    expect(screen.getByText(PROMPT)).toBeInTheDocument()
    expect(fileInput(container)).toHaveAttribute('accept', '.md,.json,.zip')
    await userEvent.click(screen.getByText(PROMPT))

    expect(click).toHaveBeenCalledOnce()
  })

  it('highlights while dragging and resets on drag leave', () => {
    render(<IngestDropzone onComplete={vi.fn()} />)
    const zone = screen.getByText(PROMPT).parentElement!

    fireEvent.dragOver(zone)
    expect(screen.getByText('Drop to ingest')).toBeInTheDocument()
    expect(zone).toHaveClass('border-primary')

    fireEvent.dragLeave(zone)
    expect(screen.getByText(PROMPT)).toBeInTheDocument()
  })

  it('indexes picked files in order, totals the results and clears the input', async () => {
    indexFileMock
      .mockResolvedValueOnce({ indexed: 2, skipped: 1 })
      .mockResolvedValueOnce({ indexed: 3, skipped: 0 })
    const onComplete = vi.fn()
    const { container } = render(<IngestDropzone onComplete={onComplete} />)
    const input = fileInput(container)

    await userEvent.upload(input, [
      new File(['Human: hi'], 'a.md', { type: 'text/markdown' }),
      new File(['[]'], 'conversations.json', { type: 'application/json' }),
    ])

    await waitFor(() => expect(onComplete).toHaveBeenCalledWith({ indexed: 5, skipped: 1 }))
    expect(indexFileMock.mock.calls.map(c => [c[0], c[1]])).toEqual([
      ['a.md', 'Human: hi'],
      ['conversations.json', '[]'],
    ])
    expect(input.value).toBe('')
    // "done" renders the same idle prompt.
    expect(screen.getByText(PROMPT)).toBeInTheDocument()
  })

  it('shows the stage, label and count while a multi-chat file is indexing', async () => {
    let finish: (value: { indexed: number; skipped: number }) => void = () => {}
    indexFileMock.mockImplementation((_name, _content, onProgress: (p: IngestProgress) => void) => {
      onProgress({ stage: 'embed', chatIndex: 1, chatTotal: 4, label: 'Garden chat' })
      return new Promise(resolve => { finish = resolve })
    })
    const onComplete = vi.fn()
    const { container } = render(<IngestDropzone onComplete={onComplete} />)

    await userEvent.upload(fileInput(container), new File(['[]'], 'conversations.json'))

    expect(await screen.findByText('Embedding')).toBeInTheDocument()
    expect(screen.getByText('Garden chat')).toBeInTheDocument()
    expect(screen.getByText('1 / 4')).toBeInTheDocument()
    expect(container.querySelector('[style]')).toHaveStyle({ width: '25%' })

    finish({ indexed: 4, skipped: 0 })
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith({ indexed: 4, skipped: 0 }))
  })

  it('shows Loading… with a minimum-width bar before the first progress report', async () => {
    indexFileMock.mockReturnValue(new Promise(() => {}))
    const { container } = render(<IngestDropzone onComplete={vi.fn()} />)

    await userEvent.upload(fileInput(container), new File(['x'], 'a.md'))

    expect(await screen.findByText('Loading…')).toBeInTheDocument()
    expect(container.querySelector('[style]')).toHaveStyle({ width: '2%' })
    expect(screen.queryByText(/ \/ /)).not.toBeInTheDocument()
  })

  it('reads conversations.json out of a dropped Claude export zip, ignoring other dropped files', async () => {
    const onComplete = vi.fn()
    render(<IngestDropzone onComplete={onComplete} />)
    const zone = screen.getByText(PROMPT).parentElement!
    const zip = zipFile('data-2026.zip', { 'conversations.json': '[{"uuid":"u"}]', 'users.json': '[]' })

    fireEvent.drop(zone, { dataTransfer: { files: [zip, new File(['x'], 'notes.txt')] } })

    await waitFor(() => expect(onComplete).toHaveBeenCalledWith({ indexed: 1, skipped: 0 }))
    expect(indexFileMock).toHaveBeenCalledOnce()
    expect(indexFileMock.mock.calls[0].slice(0, 2)).toEqual(['claude-export.json', '[{"uuid":"u"}]'])
  })

  it('does nothing when no dropped file has a supported extension', () => {
    const onComplete = vi.fn()
    render(<IngestDropzone onComplete={onComplete} />)

    fireEvent.drop(screen.getByText(PROMPT).parentElement!, { dataTransfer: { files: [new File(['x'], 'notes.txt')] } })

    expect(indexFileMock).not.toHaveBeenCalled()
    expect(screen.getByText(PROMPT)).toBeInTheDocument()
  })

  it('stops at the first failure, shows the error and recovers on Try again', async () => {
    const onComplete = vi.fn()
    const { container } = render(<IngestDropzone onComplete={onComplete} />)

    await userEvent.upload(fileInput(container), [
      zipFile('export.zip', { 'users.json': '[]' }),
      new File(['x'], 'b.md'),
    ])

    expect(await screen.findByText('Ingest failed')).toBeInTheDocument()
    expect(screen.getByText('No conversations.json found in Claude export zip')).toBeInTheDocument()
    expect(indexFileMock).not.toHaveBeenCalled()
    expect(onComplete).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText(PROMPT)).toBeInTheDocument()
  })

  it('shows a non-Error rejection as text', async () => {
    indexFileMock.mockRejectedValue('worker crashed')
    const { container } = render(<IngestDropzone onComplete={vi.fn()} />)

    await userEvent.upload(fileInput(container), new File(['x'], 'a.md'))

    expect(await screen.findByText('worker crashed')).toBeInTheDocument()
  })
})
