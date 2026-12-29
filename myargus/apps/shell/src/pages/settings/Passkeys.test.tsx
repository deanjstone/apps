import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Passkeys from './Passkeys'
import { supabase } from '../../lib/supabase'

vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      registerPasskey: vi.fn(),
      passkey: { list: vi.fn(), delete: vi.fn() },
    },
  },
}))

// Characterization tests; delete confirmation.

const LAPTOP = { id: 'pk-laptop', friendly_name: 'Laptop', created_at: '2026-07-01T00:00:00Z' }
const PHONE = { id: 'pk-phone', friendly_name: 'Phone', created_at: '2026-08-01T00:00:00Z', last_used_at: '2026-10-01T00:00:00Z' }

function renderPage() {
  return render(
    <MemoryRouter>
      <Passkeys />
    </MemoryRouter>
  )
}

describe('Passkeys settings', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.passkey.list).mockReset().mockResolvedValue({ data: [LAPTOP, PHONE], error: null } as never)
    vi.mocked(supabase.auth.passkey.delete).mockReset()
    vi.mocked(supabase.auth.registerPasskey).mockReset()
  })

  it('lists the user’s passkeys as cards under a counted heading', async () => {
    renderPage()
    expect(await screen.findByText('Laptop')).toBeInTheDocument()
    expect(screen.getByText('Phone')).toBeInTheDocument()
    const heading = screen.getByRole('heading', { name: /^Your passkeys\s*2$/ })
    expect(heading.querySelector('[data-slot="card-list-group-count"]')).toHaveTextContent('2')
    const laptop = screen.getByText('Laptop').closest('[data-slot="card-list-item"]') as HTMLElement
    expect(laptop.querySelectorAll('[data-slot="card-list-item-row"]')).toHaveLength(2)
    expect(within(laptop.querySelector('[data-slot="card-list-item-time"]') as HTMLElement).getByRole('button', { name: 'Remove' })).toBeInTheDocument()
  })

  it('shows the list error', async () => {
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: null, error: { message: 'JWT expired' } } as never)
    renderPage()
    expect(await screen.findByText('JWT expired')).toBeInTheDocument()
    expect(screen.getByText('No passkeys registered.')).toBeInTheDocument()
  })

  it('asks for confirmation instead of removing on click', async () => {
    renderPage()
    const laptop = (await screen.findByText('Laptop')).closest('[data-slot="card-list-item"]') as HTMLElement

    await userEvent.click(within(laptop).getByRole('button', { name: 'Remove' }))

    expect(supabase.auth.passkey.delete).not.toHaveBeenCalled()
    expect(await screen.findByRole('alertdialog', { name: 'Remove passkey?' })).toBeInTheDocument()
  })

  it('removes only the chosen passkey once confirmed', async () => {
    vi.mocked(supabase.auth.passkey.delete).mockResolvedValue({ data: null, error: null } as never)
    renderPage()
    const laptop = (await screen.findByText('Laptop')).closest('[data-slot="card-list-item"]') as HTMLElement

    await userEvent.click(within(laptop).getByRole('button', { name: 'Remove' }))
    const dialog = await screen.findByRole('alertdialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove passkey' }))

    expect(supabase.auth.passkey.delete).toHaveBeenCalledWith({ passkeyId: 'pk-laptop' })
    await waitFor(() => expect(screen.queryByText('Laptop')).not.toBeInTheDocument())
    expect(screen.getByText('Phone')).toBeInTheDocument()
  })

  it('keeps the passkey when the confirmation is cancelled', async () => {
    renderPage()
    const laptop = (await screen.findByText('Laptop')).closest('[data-slot="card-list-item"]') as HTMLElement

    await userEvent.click(within(laptop).getByRole('button', { name: 'Remove' }))
    const dialog = await screen.findByRole('alertdialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(supabase.auth.passkey.delete).not.toHaveBeenCalled()
    expect(screen.getByText('Laptop')).toBeInTheDocument()
  })

  it('names the passkey being removed', async () => {
    renderPage()
    const phone = (await screen.findByText('Phone')).closest('[data-slot="card-list-item"]') as HTMLElement

    await userEvent.click(within(phone).getByRole('button', { name: 'Remove' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/Phone/)).toBeInTheDocument()
  })

  it('tells unnamed passkeys apart by their dates', async () => {
    const OLD = { id: 'pk-old', created_at: '2026-03-02T00:00:00Z' }
    const NEW = { id: 'pk-new', created_at: '2026-09-04T00:00:00Z', last_used_at: '2026-10-05T00:00:00Z' }
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [OLD, NEW], error: null } as never)
    renderPage()
    const cards = await screen.findAllByText('Passkey')
    const second = cards[1].closest('[data-slot="card-list-item"]') as HTMLElement

    await userEvent.click(within(second).getByRole('button', { name: 'Remove' }))

    const description = within(await screen.findByRole('alertdialog')).getByText(/will be removed/)
    expect(description).toHaveTextContent(new Date(NEW.created_at).toLocaleDateString())
    expect(description).toHaveTextContent(new Date(NEW.last_used_at).toLocaleDateString())
    expect(description).not.toHaveTextContent(new Date(OLD.created_at).toLocaleDateString())
  })

  it('does not warn about lockout when other passkeys remain', async () => {
    renderPage()
    const laptop = (await screen.findByText('Laptop')).closest('[data-slot="card-list-item"]') as HTMLElement

    await userEvent.click(within(laptop).getByRole('button', { name: 'Remove' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).queryByText(/last passkey/i)).not.toBeInTheDocument()
  })

  it('warns that removing the last passkey falls back to magic-link sign-in', async () => {
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [LAPTOP], error: null } as never)
    renderPage()
    const laptop = (await screen.findByText('Laptop')).closest('[data-slot="card-list-item"]') as HTMLElement

    await userEvent.click(within(laptop).getByRole('button', { name: 'Remove' }))

    const dialog = await screen.findByRole('alertdialog', { name: 'Remove your last passkey?' })
    expect(within(dialog).getByText(/last passkey/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/magic link/i)).toBeInTheDocument()
  })

  it('keeps the passkey listed when removal fails', async () => {
    vi.mocked(supabase.auth.passkey.delete).mockResolvedValue({ data: null, error: { message: 'Not allowed' } } as never)
    renderPage()
    const laptop = (await screen.findByText('Laptop')).closest('[data-slot="card-list-item"]') as HTMLElement

    await userEvent.click(within(laptop).getByRole('button', { name: 'Remove' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove passkey' }))

    expect(await screen.findByText('Not allowed')).toBeInTheDocument()
    expect(screen.getByText('Laptop')).toBeInTheDocument()
  })

  it('registers a new passkey and reloads the list', async () => {
    vi.mocked(supabase.auth.registerPasskey).mockResolvedValue({ data: { friendly_name: 'Tablet' }, error: null } as never)
    renderPage()
    await screen.findByText('Laptop')

    await userEvent.click(screen.getByRole('button', { name: 'Add passkey' }))

    expect(await screen.findByText('Passkey registered: Tablet')).toBeInTheDocument()
    expect(supabase.auth.passkey.list).toHaveBeenCalledTimes(2)
  })
})
