import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const saveUrlMock = vi.fn()
vi.mock('../lib/reader-api', () => ({
  saveUrl: (...args: unknown[]) => saveUrlMock(...args),
}))

import SaveUrlDialog from './SaveUrlDialog'

const saved = {
  id: 'article-1',
  url: 'https://example.com/post',
  title: 'Some Article',
  author: null,
  description: null,
  content_html: '<p>hi</p>',
  word_count: 1,
  reading_time_mins: 1,
  saved_at: '2026-12-12T00:00:00Z',
  site_name: null,
  cover_image_url: null,
  published_at: null,
  reading_progress: 0,
  read_at: null,
  is_archived: false,
  is_favorite: false,
}

describe('SaveUrlDialog', () => {
  beforeEach(() => {
    saveUrlMock.mockReset()
  })

  it('saves the url in one server call, hands over the article, and closes', async () => {
    const user = userEvent.setup()
    saveUrlMock.mockResolvedValue(saved)
    const onSaved = vi.fn().mockResolvedValue(undefined)
    const onClose = vi.fn()

    render(<SaveUrlDialog token="token-123" onSaved={onSaved} onClose={onClose} />)

    await user.type(screen.getByPlaceholderText('https://example.com/article'), 'https://example.com/post')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(saveUrlMock).toHaveBeenCalledWith('https://example.com/post', 'token-123'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved))
    await screen.findByText('Saved!', { selector: 'p' })

    expect(onClose).not.toHaveBeenCalled()
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1), { timeout: 5000 })
  })

  it('shows an error and does not close when the save fails', async () => {
    const user = userEvent.setup()
    saveUrlMock.mockRejectedValue(new Error('Save failed (502): upstream error'))
    const onSaved = vi.fn()
    const onClose = vi.fn()

    render(<SaveUrlDialog token="token-123" onSaved={onSaved} onClose={onClose} />)

    await user.type(screen.getByPlaceholderText('https://example.com/article'), 'https://example.com/post')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await screen.findByText('Save failed (502): upstream error')
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    const input = screen.getByPlaceholderText('https://example.com/article')
    expect(input).not.toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled()
  })

  it('shows an error and does not close when the cache refresh fails', async () => {
    const user = userEvent.setup()
    saveUrlMock.mockResolvedValue(saved)
    const onSaved = vi.fn().mockRejectedValue(new Error('cache unavailable'))
    const onClose = vi.fn()

    render(<SaveUrlDialog token="token-123" onSaved={onSaved} onClose={onClose} />)

    await user.type(screen.getByPlaceholderText('https://example.com/article'), 'https://example.com/post')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await screen.findByText('cache unavailable')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('disables the input and button while saving', async () => {
    const user = userEvent.setup()
    let resolveSave!: (value: typeof saved) => void
    saveUrlMock.mockReturnValue(new Promise(resolve => { resolveSave = resolve }))
    const onSaved = vi.fn().mockResolvedValue(undefined)

    render(<SaveUrlDialog token="token-123" onSaved={onSaved} onClose={vi.fn()} />)

    await user.type(screen.getByPlaceholderText('https://example.com/article'), 'https://example.com/post')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await screen.findByRole('button', { name: 'Saving…' })
    expect(screen.getByPlaceholderText('https://example.com/article')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()

    resolveSave(saved)
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
  })

  it('calls onClose immediately when Cancel is clicked', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()

    render(<SaveUrlDialog token="token-123" onSaved={vi.fn()} onClose={onClose} />)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(saveUrlMock).not.toHaveBeenCalled()
  })
})
