// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import SettingsView from './SettingsView'
import { useThemePreference } from '@/hooks/use-theme-preference'
import { sync } from '../lib/sync'
import { getEmbedModel, getMemoryMcpUrl } from '../lib/settings'

vi.mock('../lib/sync', () => ({ sync: vi.fn(), getLastSync: vi.fn().mockReturnValue(null) }))
vi.mock('../lib/memory-sync', () => ({ syncMemoryNodes: vi.fn() }))
vi.mock('../lib/db-client', () => ({ db: { clearAll: vi.fn() } }))
vi.mock('../lib/idb', () => ({ clearAllIDB: vi.fn() }))
vi.mock('../lib/search', () => ({ invalidateEmbeddingCache: vi.fn() }))
vi.mock('../lib/okf-export', () => ({ downloadOkfBundle: vi.fn() }))

const SESSION = { user: { id: 'user-1', email: 'owner@example.com' } } as Session

// The route layout hands the shared theme choice down through the outlet, as KnowledgeLayout does.
function ThemeOutlet() {
  const theme = useThemePreference()
  return <Outlet context={theme} />
}

const renderSettings = () =>
  render(
    <MemoryRouter initialEntries={['/settings']}>
      <Routes>
        <Route element={<ThemeOutlet />}>
          <Route path="/settings" element={<SettingsView session={SESSION} />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )

beforeEach(() => {
  vi.mocked(sync).mockReset().mockResolvedValue(undefined)
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.classList.remove('dark')
})

afterEach(() => {
  cleanup()
  document.cookie = 'ds-theme=; Max-Age=0; Path=/'
  document.cookie = 'ds-font=; Max-Age=0; Path=/'
  document.documentElement.removeAttribute('data-font')
  localStorage.clear()
})

describe('SettingsView', () => {
  it('has one h1 and puts Appearance around the controls knowledge already had', () => {
    renderSettings()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Appearance', 'Sync', 'Memory', 'Embed model', 'Search', 'Index', 'Export', 'Account',
    ])
  })

  it('offers the six themes, then DS, and remembers the one picked', async () => {
    renderSettings()
    const theme = within(screen.getByRole('group', { name: 'Theme' }))
    expect(theme.getAllByRole('button').map((button) => button.textContent)).toEqual(['Default', 'T3 Chat', 'Grove', 'Ocean', 'Ember', 'Iris', 'DS'])
    await userEvent.click(theme.getByRole('button', { name: 'Grove' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'grove')
    expect(localStorage.getItem('ds-theme')).toBe('grove.system')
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

  it('switches to dark and remembers it', async () => {
    renderSettings()
    await userEvent.click(within(screen.getByRole('group', { name: 'Colour mode' })).getByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem('ds-theme')).toBe('ocean.dark')
  })

  it('still syncs with Supabase for the signed-in session', async () => {
    renderSettings()
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }))
    expect(sync).toHaveBeenCalledExactlyOnceWith(SESSION)
    expect(await screen.findByText('Sync complete')).toBeInTheDocument()
  })

  it('keeps agent-memory sync off until a URL and token are set, and keeps the token on this device', async () => {
    renderSettings()
    expect(screen.getByRole('button', { name: 'Sync memory' })).toBeDisabled()
    expect(screen.getByText('Disabled until a URL and token are set.')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('agent-memory URL'), 'https://memory.example')
    await userEvent.type(screen.getByLabelText('agent-memory auth token'), 'secret-token')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(getMemoryMcpUrl()).toBe('https://memory.example')
    expect(localStorage.getItem('knowledge:memoryMcpToken')).toBe('secret-token')
    expect(screen.getByRole('button', { name: 'Sync memory' })).toBeEnabled()
  })

  it('offers both embed models, with the current one chosen', () => {
    renderSettings()
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(2)
    expect(radios.find((radio) => (radio as HTMLInputElement).checked)).toHaveAttribute('value', getEmbedModel())
  })

  it('still asks before clearing the index', async () => {
    renderSettings()
    await userEvent.click(screen.getByRole('button', { name: 'Clear all data' }))
    expect(screen.getByText('Are you sure? This cannot be undone.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Are you sure? This cannot be undone.')).not.toBeInTheDocument()
  })

  it('offers the OKF export and shows the account', () => {
    renderSettings()
    expect(screen.getByRole('button', { name: 'Download OKF bundle' })).toBeInTheDocument()
    expect(screen.getByText('owner@example.com')).toBeInTheDocument()
  })
})
