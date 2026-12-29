import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SignIn from './SignIn'
import { supabase } from '../lib/supabase'

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithPasskey: vi.fn(),
      signInWithOtp: vi.fn(),
    },
  },
}))

// Characterization tests: pin the sign-in page's current behaviour.

describe('SignIn with a passkey', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.signInWithPasskey).mockReset()
  })

  it('asks Supabase for a passkey sign-in and shows progress', async () => {
    let finish: (value: unknown) => void = () => {}
    vi.mocked(supabase.auth.signInWithPasskey).mockReturnValue(new Promise((resolve) => { finish = resolve }) as never)
    render(<SignIn />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in with passkey' }))

    expect(supabase.auth.signInWithPasskey).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Authenticating…' })).toBeDisabled()
    finish({ data: {}, error: null })
    expect(await screen.findByRole('button', { name: 'Sign in with passkey' })).toBeEnabled()
  })

  it('shows the error Supabase returns', async () => {
    vi.mocked(supabase.auth.signInWithPasskey).mockResolvedValue({ data: null, error: { message: 'No passkey found' } } as never)
    render(<SignIn />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in with passkey' }))

    expect(await screen.findByText('No passkey found')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in with passkey' })).toBeEnabled()
  })

  it('shows the message when the WebAuthn prompt throws, such as on cancel', async () => {
    vi.mocked(supabase.auth.signInWithPasskey).mockRejectedValue(new Error('The operation was aborted'))
    render(<SignIn />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in with passkey' }))

    expect(await screen.findByText('The operation was aborted')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in with passkey' })).toBeEnabled()
  })

  it('falls back to a generic message for a non-Error throw', async () => {
    vi.mocked(supabase.auth.signInWithPasskey).mockRejectedValue('boom')
    render(<SignIn />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in with passkey' }))

    expect(await screen.findByText('Sign in failed')).toBeInTheDocument()
  })
})

describe('SignIn with an email link', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.signInWithOtp).mockReset()
  })

  async function submitEmail(email: string) {
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with email link' }))
    await userEvent.type(screen.getByPlaceholderText('you@example.com'), email)
    await userEvent.click(screen.getByRole('button', { name: 'Send link' }))
  }

  it('sends a link to an existing account only, with the email trimmed', async () => {
    vi.mocked(supabase.auth.signInWithOtp).mockResolvedValue({ data: {}, error: null } as never)
    render(<SignIn />)

    await submitEmail('  owner@example.com ')

    expect(supabase.auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'owner@example.com',
      options: { shouldCreateUser: false },
    })
    expect(await screen.findByText('Check your email')).toBeInTheDocument()
  })

  it('keeps the form open with the error when sending fails', async () => {
    vi.mocked(supabase.auth.signInWithOtp).mockResolvedValue({ data: {}, error: { message: 'Signups not allowed for otp' } } as never)
    render(<SignIn />)

    await submitEmail('stranger@example.com')

    expect(await screen.findByText('Signups not allowed for otp')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send link' })).toBeEnabled()
    expect(screen.queryByText('Check your email')).not.toBeInTheDocument()
  })
})
