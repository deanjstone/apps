import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Settings from './Settings'
import { useThemePreference } from '../hooks/use-theme-preference'
import { supabase } from '../lib/supabase'

vi.mock('../lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))

function Host() {
  const theme = useThemePreference()
  return (
    <Routes>
      <Route path="/settings" element={<Settings theme={theme} />} />
    </Routes>
  )
}

const renderSettings = () =>
  render(
    <MemoryRouter initialEntries={['/settings']}>
      <Host />
    </MemoryRouter>,
  )

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.classList.remove('dark')
})

afterEach(() => {
  document.cookie = 'ds-theme=; Max-Age=0; Path=/'
  document.cookie = 'ds-font=; Max-Age=0; Path=/'
  document.documentElement.removeAttribute('data-font')
  localStorage.clear()
})

describe('Settings', () => {
  it('has one h1 and an Appearance section', () => {
    renderSettings()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Appearance' })).toBeInTheDocument()
  })

  it('offers the six themes, then DS', () => {
    renderSettings()
    const theme = within(screen.getByRole('group', { name: 'Theme' }))
    expect(theme.getAllByRole('button').map((button) => button.textContent)).toEqual(['Default', 'T3 Chat', 'Grove', 'Ocean', 'Ember', 'Iris', 'DS'])
  })

  it('offers DS as an opt-in theme, and the Aspekta font, neither chosen by default', async () => {
    renderSettings()
    const theme = within(screen.getByRole('group', { name: 'Theme' }))
    const font = within(screen.getByRole('group', { name: 'Font' }))
    expect(theme.getByRole('button', { name: 'DS' })).toBeInTheDocument()
    expect(font.getAllByRole('button').map((button) => button.textContent)).toEqual(['Default', 'Aspekta + Azeret Mono'])
    expect(document.documentElement).not.toHaveAttribute('data-font')
    expect(document.documentElement).not.toHaveAttribute('data-theme', 'ds')
  })

  it('applies the DS theme and the Aspekta font per device, and Default font removes it again', async () => {
    renderSettings()
    await userEvent.click(within(screen.getByRole('group', { name: 'Theme' })).getByRole('button', { name: 'DS' }))
    await userEvent.click(within(screen.getByRole('group', { name: 'Font' })).getByRole('button', { name: 'Aspekta + Azeret Mono' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'ds')
    expect(document.documentElement).toHaveAttribute('data-font', 'aspekta')
    expect(localStorage.getItem('ds-theme')).toBe('ds.system')
    expect(localStorage.getItem('ds-font')).toBe('aspekta')
    expect(document.cookie).toContain('ds-font=aspekta')

    await userEvent.click(within(screen.getByRole('group', { name: 'Font' })).getByRole('button', { name: 'Default' }))
    expect(document.documentElement).not.toHaveAttribute('data-font')
    expect(localStorage.getItem('ds-font')).toBe('default')
  })

  it('applies a picked theme to the page and remembers it', async () => {
    renderSettings()
    await userEvent.click(screen.getByRole('button', { name: 'Ember' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'ember')
    expect(localStorage.getItem('ds-theme')).toBe('ember.system')
  })

  it('applies Dark from the colour mode control', async () => {
    renderSettings()
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
  })

  it('keeps passkeys and the profile reachable', () => {
    renderSettings()
    expect(screen.getByRole('link', { name: /Passkeys/ })).toHaveAttribute('href', '/settings/passkeys')
    expect(screen.getByRole('link', { name: /Profile/ })).toHaveAttribute('href', '/profile')
  })

  it('keeps sign out of every device available in Settings > Account', async () => {
    renderSettings()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out of all devices' }))
    expect(supabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'global' })
  })
})
