import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import Settings from './Settings'
import { auth, resetSupabase } from '../test/supabaseFake'

vi.mock('../lib/supabase', async () => (await import('../test/supabaseFake')).supabaseModule)

// The settings page: Appearance from the design system, then the account
// with the way out to example.invalid, where passkeys are managed.

function renderSettings(overrides: Partial<React.ComponentProps<typeof Settings>> = {}) {
  const onThemeChange = vi.fn()
  const onModeChange = vi.fn()
  render(
    <Settings
      email="owner@example.com"
      preference={{ theme: 'ocean', mode: 'system' }}
      onThemeChange={onThemeChange}
      onModeChange={onModeChange}
      {...overrides}
    />,
  )
  return { onThemeChange, onModeChange }
}

beforeEach(() => {
  resetSupabase()
})

afterEach(() => {
  cleanup()
  document.cookie = 'ds-font=; Max-Age=0; Path=/'
  document.documentElement.removeAttribute('data-font')
  localStorage.clear()
})

describe('Settings', () => {
  it('has one h1 and Appearance and Account sections', () => {
    renderSettings()
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Settings'])
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Appearance', 'Account'])
  })

  it('offers the six themes, then DS, and Light, Dark and System', () => {
    renderSettings()
    const theme = screen.getByRole('group', { name: 'Theme' })
    expect(within(theme).getAllByRole('button').map((b) => b.textContent)).toEqual(['Default', 'T3 Chat', 'Grove', 'Ocean', 'Ember', 'Iris', 'DS'])
    const mode = screen.getByRole('group', { name: 'Colour mode' })
    expect(within(mode).getAllByRole('button').map((b) => b.textContent)).toEqual(['Light', 'Dark', 'System'])
  })

  it('offers the Aspekta font, off by default, and applies it per device', () => {
    renderSettings()
    const font = within(screen.getByRole('group', { name: 'Font' }))
    expect(font.getAllByRole('button').map((button) => button.textContent)).toEqual(['Default', 'Aspekta + Azeret Mono'])
    expect(document.documentElement.getAttribute('data-font')).toBeNull()

    fireEvent.click(font.getByRole('button', { name: 'Aspekta + Azeret Mono' }))
    expect(document.documentElement.getAttribute('data-font')).toBe('aspekta')
    expect(localStorage.getItem('ds-font')).toBe('aspekta')
    expect(document.cookie).toContain('ds-font=aspekta')

    fireEvent.click(font.getByRole('button', { name: 'Default' }))
    expect(document.documentElement.getAttribute('data-font')).toBeNull()
  })

  it('reports a chosen theme and colour mode', () => {
    const { onThemeChange, onModeChange } = renderSettings()

    fireEvent.click(within(screen.getByRole('group', { name: 'Theme' })).getByRole('button', { name: 'Grove' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Colour mode' })).getByRole('button', { name: 'Dark' }))

    expect(onThemeChange).toHaveBeenCalledWith('grove')
    expect(onModeChange).toHaveBeenCalledWith('dark')
  })

  it('shows who is signed in', () => {
    renderSettings()
    expect(screen.getByText('owner@example.com')).toBeTruthy()
  })

  it('links out to myargus settings to manage passkeys', () => {
    renderSettings()
    expect(screen.getByRole('link', { name: 'Manage passkeys' }).getAttribute('href')).toBe('https://example.invalid/settings/passkeys')
  })

  it('signs out through Supabase', () => {
    renderSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(auth.signOut).toHaveBeenCalledOnce()
  })

  it('still renders when the session has no email', () => {
    renderSettings({ email: undefined })
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy()
  })
})
