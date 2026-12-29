import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthSessionMissingError } from '@supabase/supabase-js'
import PasskeyGate from './PasskeyGate'
import { supabase } from '../lib/supabase'

vi.mock('../lib/supabase', () => ({
  supabase: { auth: { registerPasskey: vi.fn(), signOut: vi.fn() } },
}))

// Characterization tests.

describe('PasskeyGate', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.registerPasskey).mockReset()
    vi.mocked(supabase.auth.signOut).mockReset().mockResolvedValue({ error: null } as never)
  })

  it('registers a passkey and reports enrolment', async () => {
    vi.mocked(supabase.auth.registerPasskey).mockResolvedValue({ data: { id: 'pk' }, error: null } as never)
    const onEnrolled = vi.fn()
    render(<PasskeyGate onEnrolled={onEnrolled} onSignedOut={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: 'Set up passkey' }))

    expect(supabase.auth.registerPasskey).toHaveBeenCalledOnce()
    expect(onEnrolled).toHaveBeenCalledOnce()
  })

  it('shows the error and does not report enrolment when registration fails', async () => {
    vi.mocked(supabase.auth.registerPasskey).mockResolvedValue({ data: null, error: { message: 'User cancelled' } } as never)
    const onEnrolled = vi.fn()
    render(<PasskeyGate onEnrolled={onEnrolled} onSignedOut={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: 'Set up passkey' }))

    expect(await screen.findByText('User cancelled')).toBeInTheDocument()
    expect(onEnrolled).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Set up passkey' })).toBeEnabled()
  })

  it('turns a dead session into a sign-in prompt instead of the raw error', async () => {
    vi.mocked(supabase.auth.registerPasskey).mockResolvedValue({ data: null, error: new AuthSessionMissingError() } as never)
    render(<PasskeyGate onEnrolled={vi.fn()} onSignedOut={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: 'Set up passkey' }))

    expect(await screen.findByText(/session has ended/i)).toBeInTheDocument()
    expect(screen.queryByText('Auth session missing!')).not.toBeInTheDocument()
  })

  it('signs out of this device only', async () => {
    render(<PasskeyGate onEnrolled={vi.fn()} onSignedOut={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
})
