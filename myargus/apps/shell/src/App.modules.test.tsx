import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from './App'
import { supabase } from './lib/supabase'
import type { MountedModule, NavModule } from './modules/types'

vi.mock('./lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      passkey: { list: vi.fn() },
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

const { Throwaway, Broken } = vi.hoisted(() => ({
  Throwaway: ({ apiBase }: { apiBase: string }) => <p>throwaway module at {apiBase}</p>,
  Broken: (): null => {
    throw new Error('module blew up')
  },
}))

// One throwaway module in place of a real one, listed and mounted the way a merge ticket would.
vi.mock('./modules/registry', async (importOriginal) => {
  const original = await importOriginal<typeof import('./modules/registry')>()
  const entry = (id: string): MountedModule => ({
    host: 'example.invalid',
    id,
    path: `/${id}`,
    label: id === 'throwaway' ? 'Throwaway' : 'Broken',
    apiBase: `/api/${id}`,
    mount: { load: async () => ({ default: id === 'throwaway' ? Throwaway : Broken }) },
  })
  const mounted = [entry('throwaway'), entry('broken')]
  const nav: NavModule[] = [...original.NAV_MODULES, ...mounted.map((module) => ({ ...module, served: 'mount' as const }))]
  return { ...original, MOUNTED_MODULES: mounted, NAV_MODULES: nav }
})

const SESSION = { user: { id: 'user-1', email: 'owner@example.com', user_metadata: {} } }

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('App module mounts', () => {
  beforeEach(() => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: SESSION }, error: null } as never)
    vi.mocked(supabase.auth.passkey.list).mockResolvedValue({ data: [{ id: 'pk' }], error: null } as never)
  })

  it('mounts a module at its path inside the shell frame, behind the session gate', async () => {
    renderAt('/throwaway/inner')
    expect(await screen.findByText('throwaway module at /api/throwaway')).toBeInTheDocument()
    expect(within(screen.getAllByRole('navigation')[0]!).getAllByRole('link', { name: /Throwaway/ }).length).toBeGreaterThan(0)
  })

  it('sends a signed-out visitor to /signin instead of the module', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as never)
    renderAt('/throwaway')
    expect(await screen.findByRole('button', { name: /passkey/i })).toBeInTheDocument()
    expect(screen.queryByText(/throwaway module/)).not.toBeInTheDocument()
  })

  it('falls back to the shell home for a path no module owns', async () => {
    renderAt('/no-such-module')
    expect(await screen.findByRole('heading', { name: 'Apps' })).toBeInTheDocument()
  })

  it('keeps the shell nav when a module throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    renderAt('/broken')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Throwaway/ }).length).toBeGreaterThan(0)
  })
})
