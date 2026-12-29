import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import AppLayout from './AppLayout'
import { auth, resetSupabase } from '../test/supabaseFake'
import type { Route } from '../lib/nav'

vi.mock('../lib/supabase', async () => (await import('../test/supabaseFake')).supabaseModule)

// The frame around every signed-in page: a header, four tabs and More on a
// phone, a sidebar from 1024px. Stockade routes by hash, so every link is a `#route` href
// and the active section follows the route, not the pathname.

function renderLayout(route: Route = 'items', onModeChange = vi.fn()) {
  return render(
    <AppLayout route={route} mode="system" onModeChange={onModeChange}>
      <p>page body</p>
    </AppLayout>,
  )
}

const tabBar = () => screen.getAllByRole('navigation', { name: 'Sections' }).find((nav) => nav.dataset.slot === 'app-shell-tabbar')!
const sidebar = () => screen.getAllByRole('navigation', { name: 'Sections' }).find((nav) => nav.closest('[data-slot="app-shell-sidebar"]'))!

beforeEach(() => {
  resetSupabase()
})

afterEach(() => {
  cleanup()
})

describe('AppLayout', () => {
  it('renders the page inside the shell', () => {
    renderLayout()
    expect(screen.getByText('page body')).toBeTruthy()
  })

  it('shows the four daily pages as tabs with hash links, and More', () => {
    renderLayout()
    const tabs = within(tabBar())
    expect(tabs.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Items', '#items'],
      ['Products', '#products'],
      ['Low Stock', '#lowstock'],
      ['Shopping', '#shopping'],
    ])
    expect(tabs.getByRole('button', { name: 'More' })).toBeTruthy()
  })

  it('lists every section in the sidebar', () => {
    renderLayout()
    expect(within(sidebar()).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '#items', '#products', '#lowstock', '#shopping', '#locations', '#categories', '#settings',
    ])
  })

  it.each([
    ['items', 'Items'],
    ['lowstock', 'Low Stock'],
    ['shopping', 'Shopping'],
  ] as const)('marks only %s as the current page in the tabs', (route, label) => {
    renderLayout(route)
    const current = within(tabBar()).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page')
    expect(current.map((link) => link.textContent)).toEqual([label])
  })

  it('keeps Locations, Categories and Settings one tap away under More', async () => {
    renderLayout()
    fireEvent.click(within(tabBar()).getByRole('button', { name: 'More' }))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Locations', '#locations'],
      ['Categories', '#categories'],
      ['Settings', '#settings'],
    ])
  })

  it.each(['locations', 'categories', 'settings'] as const)('lights More while %s is the current page', (route) => {
    renderLayout(route)
    expect(within(tabBar()).getByRole('button', { name: 'More' }).dataset.active).toBe('true')
    expect(within(tabBar()).getAllByRole('link').some((link) => link.getAttribute('aria-current') === 'page')).toBe(false)
  })

  it('closes the More sheet when a section is chosen, since a hash link does not reload the page', async () => {
    const { rerender } = renderLayout()
    fireEvent.click(within(tabBar()).getByRole('button', { name: 'More' }))
    await screen.findByRole('dialog')

    rerender(
      <AppLayout route="locations" mode="system" onModeChange={vi.fn()}>
        <p>page body</p>
      </AppLayout>,
    )

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('signs out through Supabase from the header', () => {
    renderLayout()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(auth.signOut).toHaveBeenCalledOnce()
  })

  it('names the app in the header and opens the other apps from it', async () => {
    renderLayout()
    fireEvent.click(screen.getByRole('button', { name: /Stockade/ }))
    const sheet = await screen.findByRole('dialog')
    const hrefs = within(sheet).getAllByRole('link').map((link) => link.getAttribute('href'))
    expect(hrefs).toContain('https://example.invalid/')
    expect(hrefs).toContain('https://budget.example.invalid/')
    expect(sheet.querySelector('[aria-current="true"]')?.textContent).toContain('Stockade')
  })
})
