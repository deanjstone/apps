import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import App from './App'
import { supabase } from './lib/supabase'

vi.mock('./lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(),
      onAuthStateChange: vi.fn(),
      signInWithPasskey: vi.fn(),
      signInWithOtp: vi.fn(),
    },
  },
}))
// The gate is under test, not the pages behind it: each stub names the session it was handed.
vi.mock('./pages/LibraryView', () => ({
  default: ({ session }: { session: Session }) => <p>library for {session.user.email}</p>,
}))
vi.mock('./pages/ArticleReader', () => ({
  default: ({ session }: { session: Session }) => <p>article for {session.user.email}</p>,
}))
vi.mock('./pages/SettingsView', () => ({
  default: ({ session }: { session: Session }) => <p>settings for {session.user.email}</p>,
}))

const SESSION = { user: { id: 'user-1', email: 'owner@example.com' } } as Session

type AuthListener = (event: AuthChangeEvent, session: Session | null) => void

let authListener: AuthListener = () => {}
const unsubscribe = vi.fn()

function signedIn(session: Session | null) {
  vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session }, error: null } as never)
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  )
}

// Characterization tests: pin reader's session gate, mirroring shell's App.test.tsx.
describe('reader App session gate', () => {
  beforeEach(() => {
    unsubscribe.mockReset()
    vi.mocked(supabase.auth.onAuthStateChange).mockReset().mockImplementation(((listener: AuthListener) => {
      authListener = listener
      return { data: { subscription: { unsubscribe } } }
    }) as never)
  })

  it('renders nothing until the stored session has been read', () => {
    vi.mocked(supabase.auth.getSession).mockReturnValue(new Promise(() => {}) as never)
    const { container } = renderAt('/')
    expect(container).toBeEmptyDOMElement()
  })

  it.each(['/', '/article/a1', '/settings'])('sends a signed-out visitor from %s to the sign-in page', async (path) => {
    signedIn(null)
    renderAt(path)
    expect(await screen.findByRole('button', { name: 'Sign in with a passkey' })).toBeInTheDocument()
    expect(screen.queryByText(/for owner@example.com/)).not.toBeInTheDocument()
  })

  it.each([
    ['/', 'library for owner@example.com'],
    ['/article/a1', 'article for owner@example.com'],
    ['/settings', 'settings for owner@example.com'],
  ])('opens %s for a signed-in user, handing it the session', async (path, text) => {
    signedIn(SESSION)
    renderAt(path)
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it('sends a signed-in user away from /signin to the library', async () => {
    signedIn(SESSION)
    renderAt('/signin')
    expect(await screen.findByText('library for owner@example.com')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign in with a passkey' })).not.toBeInTheDocument()
  })

  it('swaps the sign-in page for the app when the auth state changes to signed in', async () => {
    signedIn(null)
    renderAt('/signin')
    expect(await screen.findByRole('button', { name: 'Sign in with a passkey' })).toBeInTheDocument()

    act(() => authListener('SIGNED_IN', SESSION))

    expect(await screen.findByText('library for owner@example.com')).toBeInTheDocument()
  })

  it('swaps the app for the sign-in page when the auth state changes to signed out', async () => {
    signedIn(SESSION)
    renderAt('/')
    expect(await screen.findByText('library for owner@example.com')).toBeInTheDocument()

    act(() => authListener('SIGNED_OUT', null))

    expect(await screen.findByRole('button', { name: 'Sign in with a passkey' })).toBeInTheDocument()
  })

  it('stops listening for auth changes on unmount', async () => {
    signedIn(SESSION)
    const { unmount } = renderAt('/')
    expect(await screen.findByText('library for owner@example.com')).toBeInTheDocument()

    unmount()

    expect(unsubscribe).toHaveBeenCalledOnce()
  })
})
