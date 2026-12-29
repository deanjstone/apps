import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useThemePreference } from '@/hooks/use-theme-preference'
import ShellLayout from './ShellLayout'
import { supabase } from '../lib/supabase'
import { sessionFor } from '../test/session'

vi.mock('../lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))

// The app root owns the one theme choice and hands it to the layout.
function LayoutWithTheme({ userId }: { userId: string }) {
  const theme = useThemePreference()
  return <ShellLayout session={sessionFor(userId)} theme={theme} />
}

function renderAt(path: string, userId = 'user-1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<LayoutWithTheme userId={userId} />}>
          <Route path="*" element={<p>page body</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

const tabBar = () => screen.getAllByRole('navigation', { name: 'Sections' }).find((nav) => nav.dataset.slot === 'app-shell-tabbar')!

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.classList.remove('dark')
})

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia')
  document.cookie = 'ds-theme=; Max-Age=0; Path=/'
  localStorage.clear()
})

describe('ShellLayout', () => {
  it('renders the routed page inside the shell', () => {
    renderAt('/briefings')
    expect(screen.getByText('page body')).toBeInTheDocument()
  })

  it('shows four tabs and More on a phone', () => {
    renderAt('/')
    const tabs = within(tabBar())
    expect(tabs.getAllByRole('link').map((link) => link.textContent)).toEqual(['Home', 'Briefings', 'Knowledge', 'Jobs'])
    expect(tabs.getByRole('button', { name: 'More' })).toBeInTheDocument()
  })

  it('marks the active section with aria-current', () => {
    renderAt('/jobs/role-1')
    expect(within(tabBar()).getByRole('link', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page')
    expect(within(tabBar()).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current')
  })

  it('keeps Settings one tap away under More, with Profile reached from the top bar avatar', async () => {
    renderAt('/')
    await userEvent.click(within(tabBar()).getByRole('button', { name: 'More' }))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/settings'])
  })

  it('links the small avatar in the top bar to Profile, with initials when there is no picture', () => {
    renderAt('/')
    const avatar = screen.getByRole('link', { name: 'Account: owner' })
    expect(avatar).toHaveAttribute('href', '/profile')
    expect(avatar.textContent).toBe('O')
  })

  it('marks the Briefings module active on its path and a deep link under it', () => {
    renderAt('/briefings/deep')
    expect(within(tabBar()).getByRole('link', { name: 'Briefings' })).toHaveAttribute('aria-current', 'page')
  })

  it('marks the Knowledge module active on its path and a deep link under it', () => {
    renderAt('/knowledge/entities')
    expect(within(tabBar()).getByRole('link', { name: 'Knowledge' })).toHaveAttribute('aria-current', 'page')
  })

  it('lists every section in the sidebar from 1024px', () => {
    renderAt('/')
    const sidebar = screen.getAllByRole('navigation', { name: 'Sections' }).find((nav) => nav.closest('[data-slot="app-shell-sidebar"]'))!
    expect(within(sidebar).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Home', 'Briefings', 'Knowledge', 'Jobs', 'Settings',
    ])
  })

  it('gives a drill-down page a back button to its parent', () => {
    renderAt('/settings/passkeys')
    expect(screen.getByRole('link', { name: 'Back to Settings' })).toHaveAttribute('href', '/settings')
  })

  it('has no back button on a top-level page', () => {
    renderAt('/jobs')
    expect(screen.queryByRole('link', { name: /^Back/ })).not.toBeInTheDocument()
  })

  it('keeps sign out out of the top bar', () => {
    renderAt('/')
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
    expect(supabase.auth.signOut).not.toHaveBeenCalled()
  })

  it('gives Profile a back link to Home', () => {
    renderAt('/profile')
    expect(screen.getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/')
  })

  it('hides the app switcher on a tab page and shows names only on a sub page', async () => {
    const first = renderAt('/')
    expect(screen.queryByRole('button', { name: /myargus/i })).not.toBeInTheDocument()
    first.unmount()

    renderAt('/settings/passkeys')
    await userEvent.click(screen.getByRole('button', { name: /myargus/i }))
    const sheet = await screen.findByRole('dialog')
    for (const app of ['Sample', 'Stockade', 'Knowledge', 'Read', 'Ops hub', 'Briefings', 'Jobs']) {
      expect(within(sheet).getByRole('link', { name: app })).toBeInTheDocument()
    }
    expect(within(sheet).getByRole('link', { name: 'Sample' })).toHaveAttribute('href', 'https://budget.example.invalid/')
    expect(within(sheet).queryByText('Budgeting')).not.toBeInTheDocument()
    expect(sheet.querySelector('[data-slot="app-switcher-list"] .size-8')).toBeNull()
  })

  it('moves Light, Dark and System under More and remembers the choice', async () => {
    renderAt('/')
    await userEvent.click(within(tabBar()).getByRole('button', { name: 'More' }))
    const group = await screen.findByRole('group', { name: 'Colour mode' })
    await userEvent.click(within(group).getByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem('ds-theme')).toBe('ocean.dark')
  })

  it('opens the app switcher as a bottom sheet on a phone from a sub page', async () => {
    renderAt('/settings/passkeys')
    await userEvent.click(screen.getByRole('button', { name: /myargus/i }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('opens the app switcher as a popover under the trigger from md up', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('min-width: 768px'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    })
    renderAt('/settings/passkeys')
    await userEvent.click(screen.getByRole('button', { name: /myargus/i }))
    const popover = await screen.findByRole('dialog', { name: 'Switch app' })
    expect(popover).toHaveAttribute('data-slot', 'popover-content')
    expect(within(popover).getByRole('link', { name: 'Sample' })).toHaveAttribute('href', 'https://budget.example.invalid/')
  })
})
