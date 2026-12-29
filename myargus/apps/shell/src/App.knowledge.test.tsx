import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import App from './App'
import { supabase } from './lib/supabase'
import { MOUNTED_MODULES, NAV_MODULES, PENDING_MODULES } from './modules/registry'
import { sync } from './modules/knowledge/lib/sync'

vi.mock('./lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      passkey: { list: vi.fn() },
      signOut: vi.fn(),
    },
  },
}))

// The real registry, the real knowledge mount, module entry and layout: this is the assembled shell.
// Only what opens PGlite, a model worker or the network is stood in for.
vi.mock('./modules/knowledge/lib/sync', () => ({ sync: vi.fn() }))
vi.mock('./modules/knowledge/hooks/useEmbedProgress', () => ({ useEmbedProgress: () => null }))
vi.mock('./modules/knowledge/pages/SearchView', () => ({ default: () => <h1>Search page</h1> }))
vi.mock('./modules/knowledge/pages/ChatDetail', () => ({ default: () => <h1>Chat page</h1> }))
vi.mock('./modules/knowledge/pages/EntityPage', () => ({ default: () => <h1>Entity page</h1> }))
vi.mock('./modules/knowledge/pages/EntityIndexPage', () => ({ default: () => <h1>Entities page</h1> }))
vi.mock('./modules/knowledge/pages/SettingsView', () => ({ default: () => <h1>Knowledge settings page</h1> }))
vi.mock('./modules/knowledge/pages/LiveNotesPage', () => ({ default: () => <h1>Live notes page</h1> }))
vi.mock('./modules/knowledge/pages/LiveNoteDetail', () => ({ default: () => <h1>Live note page</h1> }))

const SESSION = { access_token: 'jwt-1', user: { id: 'user-1', email: 'owner@example.com', user_metadata: {} } }

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('knowledge in the assembled shell', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: SESSION }, error: null } as never)
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [{ id: 'pk' }], error: null } as never)
    vi.mocked(sync).mockReset().mockResolvedValue(undefined)
  })

  afterEach(cleanup)

  it('is mounted, listed in the nav and no longer pending', () => {
    expect(MOUNTED_MODULES.map(({ id, path }) => [id, path])).toContainEqual(['knowledge', '/knowledge'])
    expect(NAV_MODULES.find(({ id }) => id === 'knowledge')).toMatchObject({ served: 'mount', path: '/knowledge', label: 'Knowledge' })
    expect(PENDING_MODULES).not.toContain('knowledge')
  })

  it.each([
    ['/knowledge', 'Search page'],
    ['/knowledge/', 'Search page'],
    ['/knowledge/chat/claude:abc', 'Chat page'],
    ['/knowledge/entity/e1', 'Entity page'],
    ['/knowledge/entities', 'Entities page'],
    ['/knowledge/settings', 'Knowledge settings page'],
    ['/knowledge/live-notes', 'Live notes page'],
    ['/knowledge/live-notes/n1', 'Live note page'],
  ])('renders %s inside the shell frame', async (path, heading) => {
    renderAt(path)
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(within(screen.getAllByRole('navigation', { name: 'Sections' })[0]!).getAllByRole('link', { name: /Knowledge/ }).length).toBeGreaterThan(0)
    expect(screen.getByRole('navigation', { name: 'Knowledge sections' })).toBeInTheDocument()
  })

  it('syncs with the shell session when the module opens', async () => {
    renderAt('/knowledge')
    await screen.findByRole('heading', { name: 'Search page' })
    expect(sync).toHaveBeenCalledExactlyOnceWith(SESSION)
  })

  it('moves between the module sections without leaving the shell', async () => {
    renderAt('/knowledge')
    await screen.findByRole('heading', { name: 'Search page' })
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Knowledge sections' })).getByRole('link', { name: 'Entities' }))
    expect(await screen.findByRole('heading', { name: 'Entities page' })).toBeInTheDocument()
  })

  it('sends the retired standalone sign-in path to the module root', async () => {
    renderAt('/knowledge/signin')
    expect(await screen.findByRole('heading', { name: 'Search page' })).toBeInTheDocument()
  })

  it.each(['/knowledge/graph', '/knowledge/timeline'])('no longer serves the removed page %s; it opens the module root', async (path) => {
    renderAt(path)
    expect(await screen.findByRole('heading', { name: 'Search page' })).toBeInTheDocument()
  })

  it('sends a signed-out visitor to sign in instead of the module', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as never)
    renderAt('/knowledge/entities')
    expect(await screen.findByRole('button', { name: /passkey/i })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Entities page' })).not.toBeInTheDocument()
    expect(sync).not.toHaveBeenCalled()
  })
})
