import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Navigate, Outlet, Route, Routes, Link } from 'react-router-dom'
import { sessionFor } from '@/test/session'
import type { ModuleProps, MountedModule } from './types'
import { moduleRoutes } from './ModuleRoutes'

const session = sessionFor('user-1')

function Throwaway({ apiBase, session: given }: ModuleProps) {
  return (
    <div>
      <p>throwaway module at {apiBase}</p>
      <p>signed in as {given.user.id}</p>
      <Routes>
        <Route path="deep" element={<p>throwaway deep page</p>} />
      </Routes>
    </div>
  )
}

function Broken(): never {
  throw new Error('module blew up')
}

const module = (id: string, load: MountedModule['mount']['load']): MountedModule => ({
  host: 'example.invalid',
  id,
  path: `/${id}`,
  label: id,
  apiBase: `/api/${id}`,
  mount: { load },
})

const MODULES = [
  module('throwaway', async () => ({ default: Throwaway })),
  module('broken', async () => ({ default: Broken })),
  module('lost', () => Promise.reject(new Error('chunk 404'))),
]

function Frame() {
  return (
    <div>
      <nav>
        <Link to="/">shell home</Link>
        <Link to="/throwaway">to throwaway</Link>
      </nav>
      <Outlet />
    </div>
  )
}

function renderAt(path: string, modules: MountedModule[] = MODULES) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Frame />}>
          <Route path="/" element={<p>shell home page</p>} />
          {moduleRoutes(modules, session)}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('moduleRoutes', () => {
  it('mounts a module at its path with the backend base and the session it is given', async () => {
    renderAt('/throwaway')
    expect(await screen.findByText('throwaway module at /api/throwaway')).toBeInTheDocument()
    expect(screen.getByText('signed in as user-1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'shell home' })).toBeInTheDocument()
  })

  it("hands the module's own sub-routes to it", async () => {
    renderAt('/throwaway/deep')
    expect(await screen.findByText('throwaway deep page')).toBeInTheDocument()
  })

  it('loads the module only when its path is visited', async () => {
    const load = vi.fn(async () => ({ default: Throwaway }))
    renderAt('/', [module('throwaway', load)])
    expect(await screen.findByText('shell home page')).toBeInTheDocument()
    expect(load).not.toHaveBeenCalled()
  })

  it('falls back to the shell redirect for an unknown path', async () => {
    renderAt('/not-a-module')
    expect(await screen.findByText('shell home page')).toBeInTheDocument()
  })

  it('keeps the shell frame and shows an error when a module throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    renderAt('/broken')
    expect(await screen.findByRole('alert')).toHaveTextContent(/broken/i)
    expect(screen.getByRole('link', { name: 'shell home' })).toBeInTheDocument()
  })

  it('keeps the shell frame and shows an error when a module fails to load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    renderAt('/lost')
    expect(await screen.findByRole('alert')).toHaveTextContent(/lost/i)
    expect(screen.getByRole('link', { name: 'shell home' })).toBeInTheDocument()
  })

  it('leaves a failed module for a working one without carrying the error over', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    renderAt('/broken')
    await screen.findByRole('alert')
    await userEvent.click(screen.getByRole('link', { name: 'to throwaway' }))
    expect(await screen.findByText('throwaway module at /api/throwaway')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('loads a module again when the visitor retries after a load failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const load = vi.fn<MountedModule['mount']['load']>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ default: Throwaway })
    renderAt('/flaky', [module('flaky', load)])
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('throwaway module at /api/flaky')).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(2)
  })
})
