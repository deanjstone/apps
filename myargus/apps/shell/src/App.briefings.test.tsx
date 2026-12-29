import './modules/briefings/test/stub-animations'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import App from './App'
import { supabase } from './lib/supabase'
import type { Briefing } from './modules/briefings/lib/briefings'
import { createFakeHub } from './modules/briefings/test/fake-hub'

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

// The real registry and the real briefings module, behind the real session gate: what a visitor
// of the old standalone addresses (/briefings/, /briefings/?date=…) gets after the merge.
const SESSION = { user: { id: 'user-1', email: 'owner@example.com', user_metadata: {} } }

const day = (date: string, title: string): Briefing => ({
  date,
  ops: [],
  news: '',
  memories: [{ memory_id: `mem-${date}`, title, file: 'MEMORY/x.md', state: 'pending' }],
  created_at: `${date}T19:30:00.000Z`,
  updated_at: `${date}T19:30:00.000Z`,
})

const hub = createFakeHub([day('2026-10-22', 'Memory of the 22nd'), day('2026-10-21', 'Memory of the 21st')])

beforeAll(() => {
  vi.stubEnv('VITE_BRIEFINGS_API_URL', 'https://ops.example/api')
})
afterAll(() => {
  vi.unstubAllEnvs()
})
afterEach(() => {
  localStorage.clear()
})
beforeEach(() => {
  vi.stubGlobal('fetch', hub.fetch)
  vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: SESSION }, error: null } as never)
  vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [{ id: 'pk' }], error: null } as never)
})

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('the briefings module in the shell', () => {
  it.each(['/briefings', '/briefings/'])("opens the latest briefing at %s, the old standalone address", async (path) => {
    renderAt(path)

    expect(await screen.findByRole('heading', { level: 1, name: /22 Oct 2026/ })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: /last 14 days/i })).toBeInTheDocument()
  })

  it.each(['/briefings/?date=2026-10-21', '/briefings?date=2026-10-21'])('keeps the deep link %s on the day it names', async (path) => {
    const user = userEvent.setup()
    renderAt(path)

    expect(await screen.findByRole('heading', { level: 1, name: /21 Oct 2026/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /New memories/ }))
    expect(screen.getByText('Memory of the 21st')).toBeInTheDocument()
  })

  it('draws it inside the shell frame, with Briefings in the nav and no second header', async () => {
    renderAt('/briefings')
    await screen.findByRole('heading', { level: 1, name: /22 Oct 2026/ })

    const nav = screen.getAllByRole('navigation').flatMap((element) => within(element).queryAllByRole('link', { name: 'Briefings' }))
    expect(nav.length).toBeGreaterThan(0)
    expect(nav[0]).toHaveAttribute('href', '/briefings')
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  })

  it('sends a path under it that the page does not own back to the module root', async () => {
    renderAt('/briefings/nowhere')

    expect(await screen.findByRole('heading', { level: 1, name: /22 Oct 2026/ })).toBeInTheDocument()
  })

  it('asks a signed-out visitor to sign in instead of showing the briefing', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as never)
    renderAt('/briefings/?date=2026-10-21')

    expect(await screen.findByRole('button', { name: /passkey/i })).toBeInTheDocument()
    expect(screen.queryByText('Memory of the 21st')).not.toBeInTheDocument()
  })
})
