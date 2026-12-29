import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Session } from '@supabase/supabase-js'
import App from './App'
import { auth, resetSupabase } from './test/supabaseFake'

vi.mock('./lib/supabase', async () => (await import('./test/supabaseFake')).supabaseModule)
vi.mock('./lib/realtime', async () => (await import('./test/supabaseFake')).realtimeModule)

// The app as a whole: the session gate, hash routing inside the shell, and
// the theme choice that Settings and the app switcher share.

const session = { user: { id: 'user-1', email: 'owner@example.com' } } as Session

function signIn() {
  auth.getSession.mockResolvedValue({ data: { session } })
}

async function renderApp(hash = '') {
  window.location.hash = hash
  render(<App />)
  await act(async () => {})
}

// A matchMedia stand-in the test can flip, firing the `change` listeners the way a system
// appearance switch does. Returns the switch.
function stubSystemAppearance(dark: boolean) {
  const listeners = new Set<(event: { matches: boolean }) => void>()
  let matches = dark
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return matches
      },
      media: query,
      addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => listeners.delete(listener),
    }),
  })
  return (next: boolean) => {
    matches = next
    act(() => listeners.forEach((listener) => listener({ matches: next })))
  }
}

const heading = () => screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)

beforeEach(() => {
  resetSupabase()
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.classList.remove('dark')
})

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, 'matchMedia')
  window.location.hash = ''
  document.cookie = 'ds-theme=; Max-Age=0; Path=/'
  localStorage.clear()
})

describe('App', () => {
  it('shows the sign-in page without a session', async () => {
    await renderApp()
    expect(heading()).toEqual(['Sign in to Stockade'])
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull()
  })

  it('follows a system appearance change on the signed-out screen', async () => {
    const setSystemDark = stubSystemAppearance(false)
    await renderApp()
    expect(heading()).toEqual(['Sign in to Stockade'])
    expect(document.documentElement.classList.contains('dark')).toBe(false)

    setSystemDark(true)
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    setSystemDark(false)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('renders nothing until the session is known', () => {
    auth.getSession.mockReturnValue(new Promise(() => {}))
    const { container } = render(<App />)
    expect(container.innerHTML).toBe('')
  })

  it('opens on Items inside the shell when signed in with no hash', async () => {
    signIn()
    await renderApp()
    expect(heading()).toEqual(['Items'])
    const link = within(screen.getAllByRole('navigation', { name: 'Sections' })[1]).getByRole('link', { name: 'Items' })
    expect(link.getAttribute('aria-current')).toBe('page')
  })

  it.each([
    ['#products', 'Products'],
    ['#lowstock', 'Low Stock'],
    ['#shopping', 'Shopping List0'],
    ['#locations', 'Locations'],
    ['#categories', 'Categories'],
    ['#settings', 'Settings'],
  ])('routes %s to its page', async (hash, title) => {
    signIn()
    await renderApp(hash)
    expect(heading()).toEqual([title])
  })

  it('treats an unknown hash as Items', async () => {
    signIn()
    await renderApp('#nope')
    expect(heading()).toEqual(['Items'])
  })

  it('follows the hash when a tab is followed', async () => {
    signIn()
    await renderApp('#items')

    await act(async () => {
      window.location.hash = '#lowstock'
    })

    await waitFor(() => expect(heading()).toEqual(['Low Stock']))
  })

  it('shows the owner on Settings', async () => {
    signIn()
    await renderApp('#settings')
    expect(screen.getByText('owner@example.com')).toBeTruthy()
  })

  it('swaps to the sign-in page when the session ends', async () => {
    signIn()
    await renderApp()
    const listener = auth.onAuthStateChange.mock.calls[0][0] as (event: string, next: Session | null) => void

    await act(async () => listener('SIGNED_OUT', null))

    expect(heading()).toEqual(['Sign in to Stockade'])
  })

  it('applies and stores the colour mode chosen on Settings', async () => {
    signIn()
    await renderApp('#settings')

    fireEvent.click(within(screen.getByRole('group', { name: 'Colour mode' })).getByRole('button', { name: 'Dark' }))

    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem('ds-theme')).toBe('ocean.dark')
  })

  it('applies and stores the theme chosen on Settings', async () => {
    signIn()
    await renderApp('#settings')

    fireEvent.click(within(screen.getByRole('group', { name: 'Theme' })).getByRole('button', { name: 'Grove' }))

    expect(document.documentElement.getAttribute('data-theme')).toBe('grove')
    expect(localStorage.getItem('ds-theme')).toBe('grove.system')
  })
})
