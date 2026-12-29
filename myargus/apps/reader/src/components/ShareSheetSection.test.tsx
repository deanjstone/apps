import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ShareSheetSection from './ShareSheetSection'
import { useApiTokens, type ApiToken } from '../hooks/useApiTokens'

vi.mock('../hooks/useApiTokens', () => ({ useApiTokens: vi.fn() }))

const writeText = vi.fn()

const TOKEN: ApiToken = {
  id: 't1',
  name: 'iPhone',
  created_at: '2026-12-12T00:00:00Z',
  last_used_at: '2026-12-12T01:00:00Z',
  revoked_at: null,
}

function tokensReturn(overrides: Partial<ReturnType<typeof useApiTokens>> = {}) {
  const createToken = vi.fn()
  const revokeToken = vi.fn()
  vi.mocked(useApiTokens).mockReturnValue({
    tokens: [TOKEN],
    loading: false,
    error: null,
    createToken,
    revokeToken,
    ...overrides,
  })
  return { createToken, revokeToken }
}

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  tokensReturn()
})

describe('ShareSheetSection', () => {
  it('lists a token with when it was last used, and revokes it', async () => {
    const { revokeToken } = tokensReturn()
    render(<ShareSheetSection userId="user-1" />)

    expect(useApiTokens).toHaveBeenCalledWith('user-1')
    expect(screen.getByText('iPhone')).toBeInTheDocument()
    expect(screen.getByText(/Last used/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Revoke token iPhone' }))
    expect(revokeToken).toHaveBeenCalledExactlyOnceWith('t1')
  })

  it('keeps a revoked token in the list, without a Revoke button', () => {
    tokensReturn({ tokens: [{ ...TOKEN, revoked_at: '2026-12-12T02:00:00Z' }] })
    render(<ShareSheetSection userId="user-1" />)

    expect(screen.getByText('Revoked')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revoke token iPhone' })).not.toBeInTheDocument()
  })

  it('says when no token has been used yet, and when there are none', () => {
    tokensReturn({ tokens: [{ ...TOKEN, last_used_at: null }] })
    const { unmount } = render(<ShareSheetSection userId="user-1" />)
    expect(screen.getByText('Never used')).toBeInTheDocument()
    unmount()

    tokensReturn({ tokens: [] })
    render(<ShareSheetSection userId="user-1" />)
    expect(screen.getByText('No tokens yet.')).toBeInTheDocument()
  })

  it('mints a token, shows it once and copies it', async () => {
    const { createToken } = tokensReturn()
    createToken.mockResolvedValue({ token: 'rdr_abc', row: TOKEN })
    render(<ShareSheetSection userId="user-1" />)

    await userEvent.click(screen.getByRole('button', { name: 'Create token' }))

    expect(createToken).toHaveBeenCalledExactlyOnceWith('iPhone')
    const field = await screen.findByLabelText('New save token')
    expect(field).toHaveValue('rdr_abc')
    expect(screen.getByText(/shown only once/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith('rdr_abc')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('cannot create a token with no name', () => {
    render(<ShareSheetSection userId="user-1" />)
    expect(screen.getByRole('button', { name: 'Create token' })).toBeInTheDocument()

    const name = screen.getByLabelText('Token name')
    expect(name).toHaveValue('iPhone')
  })

  it('shows why a token could not be created', async () => {
    const { createToken } = tokensReturn()
    createToken.mockRejectedValue(new Error('permission denied'))
    render(<ShareSheetSection userId="user-1" />)

    await userEvent.click(screen.getByRole('button', { name: 'Create token' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('permission denied')
    expect(screen.queryByLabelText('New save token')).not.toBeInTheDocument()
  })
})
