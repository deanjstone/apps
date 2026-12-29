import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import JobsModule from './index'
import JobsPage from './JobsPage'
import { detail, role } from './fixtures'
import { sessionFor } from '@/test/session'

const auth = vi.hoisted(() => ({ signOut: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: { auth } }))

const SESSION: Session = { ...sessionFor('u1'), access_token: 'jwt-1' }
const NOW = () => new Date('2026-10-31T01:00:00Z')

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const ROLES = [
  role({ id: 'late', title: 'Late Role', agency: 'Beta Agency', closingDate: '2026-11-20', fitScore: 2 }),
  role({ id: 'soon', title: 'Soon Role', agency: 'Alpha Agency', closingDate: '2026-11-02', fitScore: 5 }),
  role({ id: 'unscored', title: 'Unscored Role', closingDate: '2026-11-10', fitScore: null }),
  role({ id: 'gone', title: 'Closed Yesterday', closingDate: '2026-10-30' }),
]

function api(overrides: Record<string, () => Response | Promise<Response>> = {}) {
  return vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname
    const handler = overrides[path]
    if (handler) return handler()
    if (path === '/jobs/roles') return json({ asOf: '2026-10-31', roles: ROLES })
    if (path === '/jobs/roles/soon') return json(detail({ ...ROLES[1], syncedAt: '2026-10-31T01:30:00.000Z' }))
    return json({ error: 'not_found' }, 404)
  })
}

// The module's route area, mounted where the shell mounts it: /jobs/*, inside a router.
function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

function Page({ fetchImpl, onSignOut = vi.fn() }: { fetchImpl: typeof fetch; onSignOut?: () => void }) {
  return (
    <>
      <JobsPage session={SESSION} apiUrl="https://api.test/jobs" onSignOut={onSignOut} fetchImpl={fetchImpl} now={NOW} />
      <Where />
    </>
  )
}

const renderPage = (fetchImpl: typeof fetch, entry = '/jobs', onSignOut?: () => void) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/jobs/*" element={<Page fetchImpl={fetchImpl} onSignOut={onSignOut} />} />
      </Routes>
    </MemoryRouter>
  )

const rowTitles = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0].textContent)

beforeEach(() => {
  auth.signOut.mockResolvedValue({ error: null })
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('roles table', () => {
  it('lists open roles by closing date, nearest first, and drops a role that has closed', async () => {
    renderPage(api())
    await screen.findByRole('table')
    expect(rowTitles()).toEqual(['Soon Role', 'Unscored Role', 'Late Role'])
  })

  it('sends the session token as a bearer to the list route', async () => {
    const fetchImpl = api()
    renderPage(fetchImpl)
    await screen.findByRole('table')
    expect(fetchImpl).toHaveBeenCalledWith('https://api.test/jobs/roles', { headers: { Authorization: 'Bearer jwt-1', Accept: 'application/json' } })
  })

  it('shows the columns the review needs for a role', async () => {
    renderPage(api())
    await screen.findByRole('table')
    const row = screen.getByRole('row', { name: /Soon Role/ })
    expect(within(row).getByText('G6')).toBeInTheDocument()
    expect(within(row).getByText('Alpha Agency')).toBeInTheDocument()
    expect(within(row).getByText(/Mon, 2 Nov/)).toBeInTheDocument()
    expect(within(row).getByText('2 days left')).toBeInTheDocument()
    expect(within(row).getByText('Example City')).toBeInTheDocument()
    expect(within(row).getByText('Flexible')).toBeInTheDocument()
    expect(within(row).getByText('$99,733 to $112,431')).toBeInTheDocument()
    expect(within(row).getByLabelText('Fit 5 out of 5')).toBeInTheDocument()
    expect(within(row).getByText('discovered')).toBeInTheDocument()
    expect(within(row).getByRole('link', { name: 'Open the listing for Soon Role' })).toHaveAttribute('href', ROLES[1].source)
  })

  it('marks an unscored role as not scored', async () => {
    renderPage(api())
    await screen.findByRole('table')
    expect(within(screen.getByRole('row', { name: /Unscored Role/ })).getByText('Not scored')).toBeInTheDocument()
  })

  it('says how many roles are open and as of when', async () => {
    renderPage(api())
    expect(await screen.findByText(/3 open roles · listed as of Sat, 31 Oct 2026/)).toBeInTheDocument()
  })

  it('re-sorts by a column and flips on the second click', async () => {
    renderPage(api())
    await screen.findByRole('table')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Role' }))
    expect(rowTitles()).toEqual(['Late Role', 'Soon Role', 'Unscored Role'])
    expect(screen.getByRole('columnheader', { name: 'Role' })).toHaveAttribute('aria-sort', 'ascending')
    await user.click(screen.getByRole('button', { name: 'Role' }))
    expect(rowTitles()).toEqual(['Unscored Role', 'Soon Role', 'Late Role'])
    await user.click(screen.getByRole('button', { name: 'Fit' }))
    expect(rowTitles()).toEqual(['Soon Role', 'Late Role', 'Unscored Role'])
  })
})

describe('role detail', () => {
  it('asks to pick a role until one is chosen', async () => {
    renderPage(api())
    await screen.findByRole('table')
    expect(screen.getByText('Pick a role')).toBeInTheDocument()
  })

  it('offers a next step from the empty pane: open the first role in the list', async () => {
    const user = userEvent.setup()
    renderPage(api())
    await screen.findByRole('table')
    await user.click(screen.getByRole('button', { name: 'Open the first role' }))
    expect(await screen.findByRole('heading', { name: 'Soon Role' })).toBeInTheDocument()
    expect(screen.queryByText('Pick a role')).not.toBeInTheDocument()
  })

  it('renders the full note, the sync time in the display zone, and puts the role in the URL', async () => {
    const fetchImpl = api()
    renderPage(fetchImpl)
    await screen.findByRole('table')
    await userEvent.click(screen.getByRole('button', { name: 'Soon Role' }))
    const pane = screen.getByRole('region', { name: 'Role detail' })
    expect(await within(pane).findByRole('heading', { name: 'Fit: 4/5' })).toBeInTheDocument()
    expect(within(pane).getByRole('heading', { level: 2, name: 'Soon Role' })).toBeInTheDocument()
    expect(within(pane).getByText('Ran a 40-seat service desk')).toBeInTheDocument()
    expect(within(pane).getByText(/Synced 31 Oct 2026, 1:30 am UTC/)).toBeInTheDocument()
    expect(fetchImpl).toHaveBeenCalledWith('https://api.test/jobs/roles/soon', expect.anything())
    expect(screen.getByTestId('where')).toHaveTextContent('/jobs?role=soon')
    expect(screen.getByRole('button', { name: 'Soon Role' })).toHaveAttribute('aria-current', 'true')
  })

  it('opens the role named in the URL', async () => {
    renderPage(api(), '/jobs?role=soon')
    expect(await screen.findByRole('heading', { name: 'Fit: 4/5' })).toBeInTheDocument()
  })

  it('shows an error in the pane, with retry, when the role cannot be loaded', async () => {
    let fail = true
    const fetchImpl = api({
      '/jobs/roles/soon': () => (fail ? json({ error: 'origin_unavailable' }, 502) : json(detail({ ...ROLES[1] }))),
    })
    renderPage(fetchImpl)
    await screen.findByRole('table')
    await userEvent.click(screen.getByRole('button', { name: 'Soon Role' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText("Couldn't load this role")).toBeInTheDocument()
    fail = false
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Fit: 4/5' })).toBeInTheDocument()
  })
})

describe('states', () => {
  it('shows a loading state before the list arrives', async () => {
    let release: (response: Response) => void = () => {}
    const pending = new Promise<Response>((resolve) => (release = resolve))
    renderPage(api({ '/jobs/roles': () => pending }))
    expect(screen.getByRole('status')).toHaveTextContent('Loading roles…')
    release(json({ asOf: '2026-10-31', roles: ROLES }))
    await screen.findByRole('table')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('says there are no open roles when the list is empty', async () => {
    renderPage(api({ '/jobs/roles': () => json({ asOf: '2026-10-31', roles: [] }) }))
    expect(await screen.findByText('No open roles')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('says there are no open roles when every listed role has closed', async () => {
    renderPage(api({ '/jobs/roles': () => json({ asOf: '2026-10-29', roles: [ROLES[3]] }) }))
    expect(await screen.findByText('No open roles')).toBeInTheDocument()
  })

  it('shows the service error and retries', async () => {
    let fail = true
    const fetchImpl = api({ '/jobs/roles': () => (fail ? json({ error: 'origin_unavailable' }, 502) : json({ asOf: '2026-10-31', roles: ROLES })) })
    renderPage(fetchImpl)
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText("Couldn't load roles")).toBeInTheDocument()
    expect(within(alert).getByText(/answered 502/)).toBeInTheDocument()
    fail = false
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })

  it('offers sign out when the session is refused', async () => {
    const onSignOut = vi.fn()
    renderPage(api({ '/jobs/roles': () => json({ error: 'Unauthorized' }, 401) }), '/jobs', onSignOut)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(onSignOut).toHaveBeenCalledOnce()
  })

  it('refreshes the list on demand', async () => {
    const fetchImpl = api()
    renderPage(fetchImpl)
    await screen.findByRole('table')
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(fetchImpl.mock.calls.filter(([url]) => String(url).endsWith('/roles'))).toHaveLength(2))
  })
})

describe('module mount', () => {
  // The module reads the real clock, so pin the day (timers stay real: the page waits on fetches).
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW() }))
  afterEach(() => vi.useRealTimers())

  const mountAt = (entry: string) =>
    render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/jobs/*"
            element={
              <>
                <JobsModule apiBase="/api/jobs" session={SESSION} />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    )

  it('renders the roles at the module root, with and without the trailing slash', async () => {
    vi.stubGlobal('fetch', api())
    mountAt('/jobs/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Open roles' })).toBeInTheDocument()
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })

  it('reads the roles with the shell session, from the jobs-api base until the thin Worker serves /api/jobs', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => json({ asOf: '2026-10-31', roles: ROLES }))
    vi.stubGlobal('fetch', fetchImpl)
    mountAt('/jobs')
    await screen.findByRole('table')
    expect(fetchImpl).toHaveBeenCalledWith('https://api.example.invalid/jobs/roles', { headers: { Authorization: 'Bearer jwt-1', Accept: 'application/json' } })
  })

  it('opens the role of a deep link', async () => {
    vi.stubGlobal('fetch', api())
    mountAt('/jobs?role=soon')
    expect(await screen.findByRole('heading', { name: 'Fit: 4/5' })).toBeInTheDocument()
  })

  it('signs out locally from an unauthorised page, through the shell session client', async () => {
    vi.stubGlobal('fetch', api({ '/jobs/roles': () => json({ error: 'Unauthorized' }, 401) }))
    mountAt('/jobs')
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('sends a path inside the module that has no page back to the module root', async () => {
    vi.stubGlobal('fetch', api())
    mountAt('/jobs/no-such-page')
    await screen.findByRole('table')
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/jobs$/)
  })
})
