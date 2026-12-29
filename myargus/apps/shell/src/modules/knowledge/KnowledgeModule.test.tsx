// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import KnowledgeModule from './index'
import { sync } from './lib/sync'

vi.mock('./lib/sync', () => ({ sync: vi.fn() }))
// The mount and the sync are under test, not the pages behind them (they open PGlite and model workers).
vi.mock('./pages/SearchView', () => ({
  default: ({ session }: { session: Session }) => <p>search for {session.user.email}</p>,
}))
vi.mock('./pages/SettingsView', () => ({
  default: ({ session }: { session: Session }) => <p>settings for {session.user.email}</p>,
}))
vi.mock('./pages/ChatDetail', () => ({ default: () => <p>chat page</p> }))
vi.mock('./pages/EntityPage', () => ({ default: () => <p>entity page</p> }))
vi.mock('./pages/EntityIndexPage', () => ({ default: () => <p>entity index page</p> }))
vi.mock('./pages/LiveNotesPage', () => ({ default: () => <p>live notes page</p> }))
vi.mock('./pages/LiveNoteDetail', () => ({ default: () => <p>live note page</p> }))
vi.mock('./hooks/useEmbedProgress', () => ({ useEmbedProgress: () => null }))

const SESSION = { user: { id: 'user-1', email: 'owner@example.com' } } as Session
const OTHER_USER = { user: { id: 'user-2', email: 'other@example.com' } } as Session

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
}

function Where() {
  const { pathname } = useLocation()
  return <p data-testid="where">{pathname}</p>
}

// The shell's side of the mount: a route at /knowledge/* inside a layout whose Outlet carries the theme.
function renderAt(path: string, session: Session = SESSION) {
  const view = (current: Session) => (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Outlet context={{ resolvedMode: 'light' }} />}>
          <Route path="/knowledge/*" element={<KnowledgeModule apiBase="/api/knowledge" session={current} />} />
        </Route>
        <Route path="*" element={<p>outside the module</p>} />
      </Routes>
      <Where />
    </MemoryRouter>
  )
  const rendered = render(view(session))
  return { ...rendered, rerenderWith: (next: Session) => rendered.rerender(view(next)) }
}

describe('knowledge module routes', () => {
  beforeEach(() => {
    setOnline(true)
    vi.mocked(sync).mockReset().mockResolvedValue(undefined)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it.each([
    ['/knowledge', 'search for owner@example.com'],
    ['/knowledge/', 'search for owner@example.com'],
    ['/knowledge/chat/c1', 'chat page'],
    ['/knowledge/entity/e1', 'entity page'],
    ['/knowledge/entities', 'entity index page'],
    ['/knowledge/settings', 'settings for owner@example.com'],
    ['/knowledge/live-notes', 'live notes page'],
    ['/knowledge/live-notes/n1', 'live note page'],
  ])('opens deep link %s', async (path, text) => {
    renderAt(path)
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it.each(['/knowledge/signin', '/knowledge/nowhere', '/knowledge/chat', '/knowledge/graph', '/knowledge/timeline'])(
    'sends %s, a path the standalone app or a bookmark left behind, to the module root',
    async (path) => {
      renderAt(path)
      expect(await screen.findByText('search for owner@example.com')).toBeInTheDocument()
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/knowledge$/)
    },
  )

  it('lists the sections under the module path, with the open one marked', async () => {
    renderAt('/knowledge/entities')
    const sections = within(await screen.findByRole('navigation', { name: 'Knowledge sections' }))
    expect(sections.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Search', '/knowledge'],
      ['Entities', '/knowledge/entities'],
      ['Live notes', '/knowledge/live-notes'],
      ['Settings', '/knowledge/settings'],
    ])
    expect(sections.getByRole('link', { name: 'Entities' })).toHaveAttribute('aria-current', 'page')
    expect(sections.getByRole('link', { name: 'Search' })).not.toHaveAttribute('aria-current')
  })

  it('gives a detail page a back link to its parent, under the module path', async () => {
    renderAt('/knowledge/live-notes/n1')
    expect(await screen.findByRole('link', { name: 'Back to live notes' })).toHaveAttribute('href', '/knowledge/live-notes')
  })

  it('navigates inside the module from the section row', async () => {
    renderAt('/knowledge')
    await screen.findByText('search for owner@example.com')
    act(() => screen.getByRole('link', { name: 'Entities' }).click())
    expect(await screen.findByText('entity index page')).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/knowledge/entities')
  })
})

describe('knowledge module sync', () => {
  beforeEach(() => {
    setOnline(true)
    vi.mocked(sync).mockReset().mockResolvedValue(undefined)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('syncs once with the shell session when it opens online', async () => {
    renderAt('/knowledge')
    expect(await screen.findByText('search for owner@example.com')).toBeInTheDocument()
    expect(sync).toHaveBeenCalledExactlyOnceWith(SESSION)
  })

  it('does not sync on open while offline', async () => {
    setOnline(false)
    renderAt('/knowledge')
    expect(await screen.findByText('search for owner@example.com')).toBeInTheDocument()
    expect(sync).not.toHaveBeenCalled()
  })

  it('keeps the module open when the open sync fails', async () => {
    vi.mocked(sync).mockRejectedValue(new Error('network down'))
    renderAt('/knowledge')
    await waitFor(() => expect(sync).toHaveBeenCalledOnce())
    expect(screen.getByText('search for owner@example.com')).toBeInTheDocument()
  })

  // : the shell hands over a new session object on a token refresh; that is not a new sign-in.
  it('does not sync again when the shell refreshes the session of the same user', async () => {
    const { rerenderWith } = renderAt('/knowledge')
    await waitFor(() => expect(sync).toHaveBeenCalledOnce())

    rerenderWith({ ...SESSION } as Session)

    expect(sync).toHaveBeenCalledOnce()
  })

  it('syncs again for a different user', async () => {
    const { rerenderWith } = renderAt('/knowledge')
    await waitFor(() => expect(sync).toHaveBeenCalledOnce())

    rerenderWith(OTHER_USER)

    await waitFor(() => expect(sync).toHaveBeenCalledTimes(2))
    expect(sync).toHaveBeenLastCalledWith(OTHER_USER)
  })

  it('syncs again with the current session when the device comes back online', async () => {
    setOnline(false)
    const { rerenderWith } = renderAt('/knowledge')
    expect(await screen.findByText('search for owner@example.com')).toBeInTheDocument()
    const refreshed = { ...SESSION, access_token: 'fresh' } as Session
    rerenderWith(refreshed)

    act(() => { window.dispatchEvent(new Event('online')) })

    expect(sync).toHaveBeenCalledExactlyOnceWith(refreshed)
  })

  it('keeps the module open when the reconnect sync fails', async () => {
    setOnline(false)
    vi.mocked(sync).mockRejectedValue(new Error('network down'))
    renderAt('/knowledge')
    expect(await screen.findByText('search for owner@example.com')).toBeInTheDocument()

    act(() => { window.dispatchEvent(new Event('online')) })

    await waitFor(() => expect(sync).toHaveBeenCalledOnce())
    expect(screen.getByText('search for owner@example.com')).toBeInTheDocument()
  })

  it('stops syncing on coming online once the module closes', async () => {
    const { unmount } = renderAt('/knowledge')
    expect(await screen.findByText('search for owner@example.com')).toBeInTheDocument()
    vi.mocked(sync).mockClear()

    unmount()
    window.dispatchEvent(new Event('online'))

    expect(sync).not.toHaveBeenCalled()
  })
})
