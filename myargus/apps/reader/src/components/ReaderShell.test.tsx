import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import ReaderShell from './ReaderShell'
import { ThemeProvider } from '../hooks/theme-context'
import { supabase } from '../lib/supabase'

vi.mock('../lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))

function renderAt(path: string, headerActions?: React.ReactNode, focus = false) {
  return render(
    <MemoryRouter basename="/reader" initialEntries={[`/reader${path}`]}>
      <ThemeProvider>
        <ReaderShell headerActions={headerActions} focus={focus}>
          <p>page body</p>
        </ReaderShell>
      </ThemeProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.classList.remove('dark')
})

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia')
  document.cookie = 'ds-theme=; Max-Age=0; Path=/'
  document.documentElement.removeAttribute('data-reading-theme')
  localStorage.clear()
  vi.mocked(supabase.auth.signOut).mockClear()
})

describe('ReaderShell', () => {
  it('renders the page inside the shell', () => {
    renderAt('/')
    expect(screen.getByText('page body')).toBeInTheDocument()
  })

  it('draws no tab bar: the library is the only section', () => {
    renderAt('/')
    expect(document.querySelector('[data-slot="app-shell-tabbar"]')).toBeNull()
  })

  it('gives the Settings link a 44 px target and leaves Sign out out of the top bar', () => {
    renderAt('/')
    const header = document.querySelector('[data-slot="app-shell-header"]') as HTMLElement
    expect(within(header).getByRole('link', { name: 'Settings' })).toHaveClass('size-11')
    expect(within(header).queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  })

  it('shows Library with a chevron as the title menu, opening the app menu names-only', () => {
    renderAt('/')
    const header = document.querySelector('[data-slot="app-shell-header"]') as HTMLElement
    expect(within(header).getByRole('heading', { level: 1, name: 'Library' })).toBeInTheDocument()
    expect(within(header).getByRole('button', { name: 'Library' })).toHaveAttribute('aria-haspopup', 'dialog')
  })

  it('opens Settings from the header, linking under /reader/', () => {
    renderAt('/')
    const header = document.querySelector('[data-slot="app-shell-header"]') as HTMLElement
    expect(within(header).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/reader/settings')
  })

  it('gives Settings a back button to the library', () => {
    renderAt('/settings')
    expect(screen.getByRole('link', { name: 'Back to library' })).toHaveAttribute('href', '/reader')
  })

  it('shows the article in focus mode: no header, no actions, just the back control', () => {
    renderAt('/article/a1', <button type="button">Favourite</button>, true)
    expect(document.querySelector('[data-slot="app-shell-header"]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to library' })).toHaveAttribute('href', '/reader')
    expect(screen.getByText('page body')).toBeInTheDocument()
  })

  it('gives an article a back button to the library', () => {
    renderAt('/article/a1')
    expect(screen.getByRole('link', { name: 'Back to library' })).toHaveAttribute('href', '/reader')
  })

  it('has no back button on the library or settings', () => {
    renderAt('/')
    expect(screen.queryByRole('link', { name: /^Back/ })).not.toBeInTheDocument()
  })

  it('puts the page actions in the header, before Settings', () => {
    renderAt('/article/a1', <button type="button">Favourite</button>)
    const header = document.querySelector('[data-slot="app-shell-header"]') as HTMLElement
    expect(within(header).getAllByRole('button').map((button) => button.textContent || button.getAttribute('aria-label'))).toEqual([
      expect.stringContaining('Read'),
      'Favourite',
    ])
    expect(within(header).getByRole('link', { name: 'Settings' })).toBeInTheDocument()
    expect(within(header).getByRole('button', { name: 'Favourite' }).compareDocumentPosition(within(header).getByRole('link', { name: 'Settings' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('leaves Sign out to the Settings page only', () => {
    renderAt('/')
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
    expect(supabase.auth.signOut).not.toHaveBeenCalled()
  })

  it('opens the app switcher from the Library title, with Read marked current and names only', async () => {
    renderAt('/')
    await userEvent.click(screen.getByRole('button', { name: 'Library' }))
    const sheet = await screen.findByRole('dialog')
    for (const app of ['myargus', 'Sample', 'Stockade', 'Knowledge', 'Ops hub', 'Briefings', 'Jobs']) {
      expect(within(sheet).getByRole('link', { name: app })).toBeInTheDocument()
    }
    expect(within(sheet).getByRole('link', { name: 'Sample' })).toHaveAttribute('href', 'https://budget.example.invalid/')
    expect(within(sheet).getByRole('link', { name: 'myargus' })).toHaveAttribute('href', 'https://example.invalid/')
    expect(within(sheet).getByRole('link', { name: 'Read' })).toHaveAttribute('aria-current', 'true')
    expect(within(sheet).queryByText('Read-later & article library')).not.toBeInTheDocument()
  })

  it('switches to dark from the app switcher and remembers it', async () => {
    renderAt('/')
    await userEvent.click(screen.getByRole('button', { name: 'Library' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem('ds-theme')).toBe('ocean.dark')
  })

  it('shows the offline notice inside the page when the network is gone', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    renderAt('/')
    expect(screen.getByRole('status')).toHaveTextContent('Offline — reading from cache')
    vi.restoreAllMocks()
  })
})
