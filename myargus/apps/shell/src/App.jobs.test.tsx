import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from './App'
import { supabase } from './lib/supabase'
import { MOUNTED_MODULES, NAV_MODULES, PENDING_MODULES } from './modules/registry'
import { detail, role } from './modules/jobs/fixtures'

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

// The real registry and the real jobs mount: this is the assembled shell, not a throwaway module.
const SESSION = { access_token: 'jwt-1', user: { id: 'user-1', email: 'owner@example.com', user_metadata: {} } }
const SOON = role({ id: 'soon', title: 'Soon Role', closingDate: '2026-11-02', fitScore: 5 })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('jobs in the assembled shell', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-31T01:00:00Z') })
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: SESSION }, error: null } as never)
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [{ id: 'pk' }], error: null } as never)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const { pathname } = new URL(String(input))
        if (pathname === '/jobs/roles') return json({ asOf: '2026-10-31', roles: [SOON] })
        if (pathname === '/jobs/roles/soon') return json(detail({ ...SOON, syncedAt: '2026-10-31T01:30:00.000Z' }))
        return json({ error: 'not_found' }, 404)
      }),
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('is mounted, listed in the nav and no longer pending', () => {
    expect(MOUNTED_MODULES.map(({ id, path }) => [id, path])).toContainEqual(['jobs', '/jobs'])
    expect(NAV_MODULES.find(({ id }) => id === 'jobs')).toMatchObject({ served: 'mount', path: '/jobs', label: 'Jobs' })
    expect(PENDING_MODULES).not.toContain('jobs')
  })

  it.each(['/jobs', '/jobs/'])('renders the open roles at %s inside the shell frame', async (path) => {
    renderAt(path)
    expect(await screen.findByRole('heading', { level: 1, name: 'Open roles' })).toBeInTheDocument()
    expect(await screen.findByRole('row', { name: /Soon Role/ })).toBeInTheDocument()
    expect(within(screen.getAllByRole('navigation')[0]!).getAllByRole('link', { name: /Jobs/ }).length).toBeGreaterThan(0)
  })

  it('opens a role deep link', async () => {
    renderAt('/jobs?role=soon')
    expect(await screen.findByRole('heading', { name: 'Fit: 4/5' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Role detail' })).toBeInTheDocument()
  })

  it('sends a signed-out visitor to sign in instead of the roles', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as never)
    renderAt('/jobs?role=soon')
    expect(await screen.findByRole('button', { name: /passkey/i })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Open roles' })).not.toBeInTheDocument()
  })
})
