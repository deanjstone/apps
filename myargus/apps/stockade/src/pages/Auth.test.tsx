import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import Auth from './Auth'
import { supabase } from '../lib/supabase'

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithPasskey: vi.fn(),
      signInWithPassword: vi.fn(),
    },
  },
}))

// Characterization tests for stockade's sign-in page, moved onto the design system's
// login block: passkey first, password below, on stockade's own origin.

function button(name: string) {
  return screen.getByRole('button', { name }) as HTMLButtonElement
}

afterEach(() => {
  cleanup()
})

describe('Auth with a passkey', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.signInWithPasskey).mockReset()
  })

  it('asks Supabase for a passkey sign-in and shows progress until it settles', async () => {
    let finish: (value: unknown) => void = () => {}
    vi.mocked(supabase.auth.signInWithPasskey).mockReturnValue(new Promise((resolve) => { finish = resolve }) as never)
    render(<Auth />)

    fireEvent.click(button('Sign in with a passkey'))

    expect(supabase.auth.signInWithPasskey).toHaveBeenCalledOnce()
    await waitFor(() => expect(button('Sign in with a passkey').getAttribute('aria-busy')).toBe('true'))
    expect(button('Sign in with a passkey').disabled).toBe(true)
    finish({ data: {}, error: null })
    await waitFor(() => expect(button('Sign in with a passkey').disabled).toBe(false))
    expect(button('Sign in with a passkey').getAttribute('aria-busy')).toBe('false')
  })

  it('shows the error Supabase returns', async () => {
    vi.mocked(supabase.auth.signInWithPasskey).mockResolvedValue({ data: null, error: { message: 'No passkey found' } } as never)
    render(<Auth />)

    fireEvent.click(button('Sign in with a passkey'))

    expect(await screen.findByText('No passkey found')).toBeTruthy()
    expect(button('Sign in with a passkey').disabled).toBe(false)
  })

  it('shows the message when the WebAuthn prompt throws, such as on cancel', async () => {
    vi.mocked(supabase.auth.signInWithPasskey).mockRejectedValue(new Error('The operation was aborted'))
    render(<Auth />)

    fireEvent.click(button('Sign in with a passkey'))

    expect(await screen.findByText('The operation was aborted')).toBeTruthy()
  })

  it('falls back to a generic message for a non-Error throw', async () => {
    vi.mocked(supabase.auth.signInWithPasskey).mockRejectedValue('boom')
    render(<Auth />)

    fireEvent.click(button('Sign in with a passkey'))

    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy()
  })

  it('names the app in the sign-in heading', () => {
    render(<Auth />)

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sign in to Stockade')
  })

  it('links to myargus settings to manage passkeys', () => {
    render(<Auth />)

    expect(screen.getByRole('link', { name: 'myargus settings' }).getAttribute('href'))
      .toBe('https://example.invalid/settings/passkeys')
  })
})

describe('Auth with a password', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.signInWithPassword).mockReset()
    vi.mocked(supabase.auth.signInWithPasskey).mockReset()
  })

  function submitPassword(email: string, password: string) {
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
    fireEvent.click(button('Sign in'))
  }

  it('shows the password form beside the passkey button, with no toggle to open it', () => {
    render(<Auth />)

    expect(screen.getByLabelText('Email')).toBeTruthy()
    expect(screen.getByLabelText('Password')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Use password instead/ })).toBeNull()
    expect(button('Sign in with a passkey')).toBeTruthy()
  })

  it('clears a passkey error when a password sign-in starts', async () => {
    vi.mocked(supabase.auth.signInWithPasskey).mockResolvedValue({ data: null, error: { message: 'No passkey found' } } as never)
    vi.mocked(supabase.auth.signInWithPassword).mockResolvedValue({ data: {}, error: null } as never)
    render(<Auth />)
    fireEvent.click(button('Sign in with a passkey'))
    await screen.findByText('No passkey found')

    submitPassword('owner@example.com', 'hunter22')

    await waitFor(() => expect(screen.queryByText('No passkey found')).toBeNull())
  })

  it('signs in with the entered credentials', async () => {
    vi.mocked(supabase.auth.signInWithPassword).mockResolvedValue({ data: {}, error: null } as never)
    render(<Auth />)

    submitPassword('owner@example.com', 'hunter22')

    await waitFor(() => expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'owner@example.com', password: 'hunter22' }))
  })

  it('shows the error and re-enables the button when sign-in fails', async () => {
    vi.mocked(supabase.auth.signInWithPassword).mockResolvedValue({ data: {}, error: { message: 'Invalid login credentials' } } as never)
    render(<Auth />)

    submitPassword('owner@example.com', 'wrong-pass')

    expect(await screen.findByText('Invalid login credentials')).toBeTruthy()
    await waitFor(() => expect(button('Sign in').disabled).toBe(false))
  })
})
