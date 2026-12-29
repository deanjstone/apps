import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Profile from './Profile'
import { supabase } from '../lib/supabase'
import { sessionFor } from '../test/session'

vi.mock('../lib/supabase', () => ({
  supabase: { auth: { signOut: vi.fn(), updateUser: vi.fn() } },
}))

const SESSION = sessionFor('user-1', { user_metadata: { display_name: 'Sam' }, email: 'owner@example.com' })

describe('Profile', () => {
  it('has one h1 and the account email', () => {
    render(<Profile session={SESSION} />)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument()
    expect(screen.getByText(/owner@example\.com/)).toBeInTheDocument()
  })

  it('signs out of this device with the local scope', async () => {
    vi.mocked(supabase.auth.signOut).mockResolvedValue({ error: null } as never)
    render(<Profile session={SESSION} />)
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(supabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' })
  })
})
