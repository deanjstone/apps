import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { AuthRetryableFetchError, AuthSessionMissingError } from '@supabase/supabase-js'
import App from './App'
import { supabase } from './lib/supabase'

vi.mock('./lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      passkey: { list: vi.fn() },
      registerPasskey: vi.fn(),
      refreshSession: vi.fn(),
      signOut: vi.fn(),
    },
    schema: vi.fn(() => ({
      from: () => ({
        select: () => ({ order: async () => ({ data: [], error: null }) }),
        upsert: async () => ({ data: null, error: null }),
        delete: () => ({ eq: async () => ({ data: null, error: null }) }),
      }),
    })),
  },
}))

const SESSION = { user: { id: 'user-1', email: 'owner@example.com', user_metadata: {} } }

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  )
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

describe('App appearance on the signed-out screen', () => {
  beforeEach(() => {
    document.documentElement.classList.remove('dark')
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as never)
  })

  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia')
  })

  it('follows a system appearance change on the signed-out screen', async () => {
    const setSystemDark = stubSystemAppearance(false)
    renderAt('/signin')
    expect(await screen.findByRole('button', { name: /passkey/i })).toBeInTheDocument()
    expect(document.documentElement).not.toHaveClass('dark')

    setSystemDark(true)
    expect(document.documentElement).toHaveClass('dark')

    setSystemDark(false)
    expect(document.documentElement).not.toHaveClass('dark')
  })
})

describe('App auth gate for a shell route', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [{ id: 'pk' }], error: null } as never)
  })

  it('redirects a signed-out visitor from /profile to /signin', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as never)
    renderAt('/profile')
    expect(await screen.findByRole('button', { name: /passkey/i })).toBeInTheDocument()
  })

  it('renders the profile for a signed-in user with a passkey', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: SESSION }, error: null } as never)
    renderAt('/profile')
    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument()
  })
})

// Characterization tests: the passkey gate in front of every route.
describe('App passkey gate', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: SESSION }, error: null } as never)
    vi.mocked(supabase.auth.passkey.list).mockReset()
    vi.mocked(supabase.auth.refreshSession).mockReset()
    vi.mocked(supabase.auth.signOut).mockReset()
  })

  it('sends a signed-in user with no passkey to enrolment instead of the route', async () => {
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [], error: null } as never)
    renderAt('/profile')
    expect(await screen.findByRole('button', { name: 'Set up passkey' })).toBeInTheDocument()
  })

  it('shows no gate and signs out locally when the session is dead', async () => {
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: null, error: new AuthSessionMissingError() } as never)
    vi.mocked(supabase.auth.refreshSession).mockResolvedValue({ data: { session: null }, error: new AuthSessionMissingError() } as never)
    vi.mocked(supabase.auth.signOut).mockResolvedValue({ error: null } as never)
    renderAt('/profile')

    expect(await screen.findByRole('button', { name: /sign in with passkey/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Set up passkey' })).not.toBeInTheDocument()
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('refreshes the session when the lookup fails and opens the route if the retry succeeds', async () => {
    vi.mocked(supabase.auth.passkey.list)
      .mockResolvedValueOnce({ data: null, error: { message: 'JWT expired' } } as never)
      .mockResolvedValue({ data: [{ id: 'pk' }], error: null } as never)
    vi.mocked(supabase.auth.refreshSession).mockResolvedValue({ data: { session: SESSION }, error: null } as never)
    renderAt('/profile')

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument()
    expect(supabase.auth.signOut).not.toHaveBeenCalled()
  })

  it('offers retry and sign out, not the gate, when the passkey lookup keeps failing', async () => {
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } } as never)
    vi.mocked(supabase.auth.refreshSession).mockResolvedValue({
      data: { session: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    } as never)
    renderAt('/profile')

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Set up passkey' })).not.toBeInTheDocument()
    expect(supabase.auth.signOut).not.toHaveBeenCalled()
  })

  it('retries the lookup from the failure screen', async () => {
    vi.mocked(supabase.auth.passkey.list)
      .mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } } as never)
      .mockResolvedValue({ data: [{ id: 'pk' }], error: null } as never)
    vi.mocked(supabase.auth.refreshSession).mockResolvedValue({
      data: { session: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    } as never)
    renderAt('/profile')

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument()
  })

  it('signs out locally from the failure screen', async () => {
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } } as never)
    vi.mocked(supabase.auth.refreshSession).mockResolvedValue({
      data: { session: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    } as never)
    vi.mocked(supabase.auth.signOut).mockResolvedValue({ error: null } as never)
    renderAt('/profile')

    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))

    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(await screen.findByRole('button', { name: /sign in with passkey/i })).toBeInTheDocument()
  })

  it('signs out locally from the enrolment gate', async () => {
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [], error: null } as never)
    vi.mocked(supabase.auth.signOut).mockResolvedValue({ error: null } as never)
    renderAt('/profile')

    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))

    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(await screen.findByRole('button', { name: /sign in with passkey/i })).toBeInTheDocument()
  })

  it('opens the route once enrolment succeeds', async () => {
    vi.mocked(supabase.auth.passkey.list)
      .mockResolvedValueOnce({ data: [], error: null } as never)
      .mockResolvedValue({ data: [{ id: 'pk' }], error: null } as never)
    vi.mocked(supabase.auth.registerPasskey).mockResolvedValue({ data: { id: 'pk' }, error: null } as never)
    renderAt('/profile')

    await userEvent.click(await screen.findByRole('button', { name: 'Set up passkey' }))

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument()
  })
})

describe('App unknown routes', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [{ id: 'pk' }], error: null } as never)
  })

  it('redirects a signed-out visitor from a removed page to /signin', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as never)
    renderAt('/setup/chat-bot/matrix')
    expect(await screen.findByRole('button', { name: /passkey/i })).toBeInTheDocument()
  })

  it('redirects a signed-in user from an unknown path to home', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: SESSION }, error: null } as never)
    renderAt('/no-such-page')
    expect(await screen.findByRole('heading', { name: 'Apps' })).toBeInTheDocument()
  })
})

// The passkey check runs once per signed-in user, not once per session object: auth-js emits a
// new session object on focus and refresh, and those must not re-run the lookup.
describe('App passkey check per user', () => {
  const OTHER_SESSION = { user: { id: 'user-2', email: 'other@example.com', user_metadata: {} } }

  function emitAuthChange(event: string, session: unknown) {
    const callback = vi.mocked(supabase.auth.onAuthStateChange).mock.calls.at(-1)![0]
    act(() => {
      void callback(event as never, session as never)
    })
  }

  beforeEach(() => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: SESSION }, error: null } as never)
    vi.mocked(supabase.auth.onAuthStateChange).mockClear()
    vi.mocked(supabase.auth.passkey.list).mockReset()
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [{ id: 'pk' }], error: null } as never)
  })

  it("ignores an earlier user's answer that lands after the switch", async () => {
    let answerFirst: (value: unknown) => void = () => {}
    vi.mocked(supabase.auth.passkey.list).mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve }) as never)
    renderAt('/profile')
    await vi.waitFor(() => expect(supabase.auth.passkey.list).toHaveBeenCalledTimes(1))

    emitAuthChange('SIGNED_IN', OTHER_SESSION)
    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument()

    await act(async () => answerFirst({ data: [], error: null }))
    expect(screen.getByRole('heading', { name: 'Profile' })).toBeInTheDocument()
  })

  it('runs one passkey lookup for the same user across new session objects', async () => {
    renderAt('/profile')
    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument()

    emitAuthChange('SIGNED_IN', { user: { ...SESSION.user } })
    emitAuthChange('TOKEN_REFRESHED', { user: { ...SESSION.user } })
    emitAuthChange('SIGNED_IN', { user: { ...SESSION.user } })

    expect(supabase.auth.passkey.list).toHaveBeenCalledTimes(1)
  })

  it('runs the lookup again after sign-out and sign-in', async () => {
    renderAt('/profile')
    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument()

    emitAuthChange('SIGNED_OUT', null)
    emitAuthChange('SIGNED_IN', { user: { ...SESSION.user } })

    expect(await screen.findByRole('heading', { name: 'Apps' })).toBeInTheDocument()
    expect(supabase.auth.passkey.list).toHaveBeenCalledTimes(2)
  })

  it('checks a new user from scratch and shows no signed-in page until that check resolves', async () => {
    renderAt('/profile')
    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument()

    let resolveSecondLookup: (value: unknown) => void = () => {}
    vi.mocked(supabase.auth.passkey.list).mockImplementationOnce(
      () => new Promise((resolve) => { resolveSecondLookup = resolve }) as never,
    )
    emitAuthChange('SIGNED_IN', OTHER_SESSION)

    expect(supabase.auth.passkey.list).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('heading', { name: 'Profile' })).not.toBeInTheDocument()

    await act(async () => resolveSecondLookup({ data: [{ id: 'pk-2' }], error: null }))
    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument()
  })
})
