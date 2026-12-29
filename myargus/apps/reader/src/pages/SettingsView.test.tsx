import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import SettingsView from './SettingsView'
import { ThemeProvider } from '../hooks/theme-context'
import { useLabels } from '../hooks/useLabels'
import { useApiTokens } from '../hooks/useApiTokens'
import { supabase } from '../lib/supabase'

vi.mock('../lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
vi.mock('../hooks/useLabels', () => ({ useLabels: vi.fn() }))
vi.mock('../hooks/useApiTokens', () => ({ useApiTokens: vi.fn() }))

const SESSION = { user: { id: 'user-1', email: 'owner@example.com' } } as Session
const LABELS = [
  { id: 'l1', name: 'Tech', color: '#6366f1' },
  { id: 'l2', name: 'Food', color: '#22c55e' },
]

const createLabel = vi.fn()
const deleteLabel = vi.fn()

function labelsReturn(overrides: Partial<ReturnType<typeof useLabels>> = {}) {
  vi.mocked(useLabels).mockReturnValue({
    labels: LABELS,
    loading: false,
    createLabel,
    deleteLabel,
    getArticleLabels: vi.fn(),
    setArticleLabels: vi.fn(),
    ...overrides,
  })
}

function tokensReturn(overrides: Partial<ReturnType<typeof useApiTokens>> = {}) {
  vi.mocked(useApiTokens).mockReturnValue({
    tokens: [],
    loading: false,
    error: null,
    createToken: vi.fn(),
    revokeToken: vi.fn(),
    ...overrides,
  })
}

function renderSettings() {
  return render(
    <MemoryRouter basename="/reader" initialEntries={['/reader/settings']}>
      <ThemeProvider>
        <SettingsView session={SESSION} />
      </ThemeProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  createLabel.mockReset().mockResolvedValue({})
  deleteLabel.mockReset()
  vi.mocked(supabase.auth.signOut).mockClear()
  labelsReturn()
  tokensReturn()
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.classList.remove('dark')
})

afterEach(() => {
  document.cookie = 'ds-theme=; Max-Age=0; Path=/'
  document.cookie = 'ds-font=; Max-Age=0; Path=/'
  document.documentElement.removeAttribute('data-font')
  localStorage.clear()
})

describe('SettingsView', () => {
  it('has one h1, Settings, over Appearance, Labels, Share sheet and Account sections', () => {
    renderSettings()
    expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual(['Settings'])
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Appearance',
      'Labels',
      'Share sheet',
      'Account',
    ])
  })

  it('lists the labels', () => {
    renderSettings()
    const labels = screen.getByRole('region', { name: 'Labels' })
    expect(within(labels).getByText('Tech')).toBeInTheDocument()
    expect(within(labels).getByText('Food')).toBeInTheDocument()
  })

  it('says when there are no labels, and while they load', () => {
    labelsReturn({ labels: [] })
    const { unmount } = renderSettings()
    expect(screen.getByText('No labels yet')).toBeInTheDocument()
    unmount()
    labelsReturn({ labels: [], loading: true })
    renderSettings()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('creates a label with the chosen colour, trimming the name', async () => {
    renderSettings()
    await userEvent.type(screen.getByPlaceholderText('Label name'), '  Reading ')
    await userEvent.click(screen.getByRole('button', { name: 'Colour #ec4899' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(createLabel).toHaveBeenCalledExactlyOnceWith('Reading', '#ec4899', 'user-1')
    expect(screen.getByPlaceholderText('Label name')).toHaveValue('')
  })

  it('cannot add a label with no name', () => {
    renderSettings()
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
  })

  it('shows why a label could not be created and keeps the name', async () => {
    createLabel.mockRejectedValue(new Error('duplicate key value'))
    renderSettings()
    await userEvent.type(screen.getByPlaceholderText('Label name'), 'Tech')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByText('duplicate key value')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Label name')).toHaveValue('Tech')
  })

  it('removes a label', async () => {
    renderSettings()
    await userEvent.click(screen.getByRole('button', { name: 'Remove label Tech' }))
    expect(deleteLabel).toHaveBeenCalledExactlyOnceWith('l1')
  })

  it('shows the account email and signs out', async () => {
    renderSettings()
    const account = screen.getByRole('region', { name: 'Account' })
    expect(within(account).getByText('owner@example.com')).toBeInTheDocument()
    await userEvent.click(within(account).getByRole('button', { name: 'Sign out' }))
    expect(supabase.auth.signOut).toHaveBeenCalledOnce()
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

  it('picks a theme and a colour mode, and remembers both', async () => {
    renderSettings()
    await userEvent.click(screen.getByRole('button', { name: /Grove/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }))

    expect(document.documentElement).toHaveAttribute('data-theme', 'grove')
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem('ds-theme')).toBe('grove.dark')
  })
})
