import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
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

// Characterization tests for reader's sign-in page, moved onto the frontend `login` block.

describe('SignIn with a passkey', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.signInWithPasskey).mockReset()
  })

  it('asks Supabase for a passkey sign-in and shows progress', async () => {
    let finish: (value: unknown) => void = () => {}
    vi.mocked(supabase.auth.signInWithPasskey).mockReturnValue(new Promise((resolve) => { finish = resolve }) as never)
    render(<SignIn />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }))

    expect(supabase.auth.signInWithPasskey).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Sign in with a passkey' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Sign in with a passkey' })).toHaveAttribute('aria-busy', 'true')
    finish({ data: {}, error: null })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in with a passkey' })).toBeEnabled())
    expect(screen.queryByText(/failed/i)).not.toBeInTheDocument()
  })

  it('shows the error Supabase returns', async () => {
    vi.mocked(supabase.auth.signInWithPasskey).mockResolvedValue({ data: null, error: { message: 'No passkey found' } } as never)
    render(<SignIn />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }))

    expect(await screen.findByText('No passkey found')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in with a passkey' })).toBeEnabled()
  })

  it('shows the message when the WebAuthn prompt throws, such as on cancel', async () => {
    vi.mocked(supabase.auth.signInWithPasskey).mockRejectedValue(new Error('The operation was aborted'))
    render(<SignIn />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }))

    expect(await screen.findByText('The operation was aborted')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in with a passkey' })).toBeEnabled()
  })

  it('falls back to a generic message for a non-Error throw', async () => {
    vi.mocked(supabase.auth.signInWithPasskey).mockRejectedValue('boom')
    render(<SignIn />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }))

    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument()
  })

  it('clears the previous error when retrying', async () => {
    vi.mocked(supabase.auth.signInWithPasskey)
      .mockResolvedValueOnce({ data: null, error: { message: 'No passkey found' } } as never)
      .mockResolvedValue({ data: {}, error: null } as never)
    render(<SignIn />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }))
    expect(await screen.findByText('No passkey found')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in with a passkey' })).toBeEnabled())
    expect(screen.queryByText('No passkey found')).not.toBeInTheDocument()
  })
})

describe('SignIn with an email link', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.signInWithOtp).mockReset()
  })

  async function submitEmail(email: string) {
    await userEvent.type(screen.getByLabelText('Email'), email)
    await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }))
  }

  it('offers both ways in on the first screen', () => {
    render(<SignIn />)
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to Read' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in with a passkey' })).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
  })

  it('sends a link to an existing account only, with the email trimmed', async () => {
    vi.mocked(supabase.auth.signInWithOtp).mockResolvedValue({ data: {}, error: null } as never)
    render(<SignIn />)

    await submitEmail('  owner@example.com ')

    expect(supabase.auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'owner@example.com',
      options: { shouldCreateUser: false },
    })
    expect(await screen.findByText(/Check your email/)).toBeInTheDocument()
  })

  it('keeps the form open with the error when sending fails', async () => {
    vi.mocked(supabase.auth.signInWithOtp).mockResolvedValue({ data: {}, error: { message: 'Signups not allowed for otp' } } as never)
    render(<SignIn />)

    await submitEmail('stranger@example.com')

    expect(await screen.findByText('Signups not allowed for otp')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toBeEnabled()
    expect(screen.queryByText(/Check your email/)).not.toBeInTheDocument()
  })

  it('shows progress while the link is sending', async () => {
    let finish: (value: unknown) => void = () => {}
    vi.mocked(supabase.auth.signInWithOtp).mockReturnValue(new Promise((resolve) => { finish = resolve }) as never)
    render(<SignIn />)

    await submitEmail('owner@example.com')

    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toHaveAttribute('aria-busy', 'true')
    finish({ data: {}, error: null })
    expect(await screen.findByText(/Check your email/)).toBeInTheDocument()
  })

  it('names the address the link went to, and Use a different email returns to the form', async () => {
    vi.mocked(supabase.auth.signInWithOtp).mockResolvedValue({ data: {}, error: null } as never)
    render(<SignIn />)
    await submitEmail('owner@example.com')

    expect(await screen.findByText('owner@example.com')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Use a different email' }))

    expect(screen.getByLabelText('Email')).toBeInTheDocument()
  })
})
