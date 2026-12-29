import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Home from './Home'
import { sessionFor } from '../test/session'
import { createFakeQuickLinksServer, type FakeQuickLinksServerOptions } from '../test/quick-links-server'

const mockSchema = vi.hoisted(() => vi.fn<(name: string) => unknown>())

vi.mock('../lib/supabase', () => ({
  supabase: { schema: mockSchema },
}))

const SESSION = sessionFor('user-1', { user_metadata: { display_name: 'Sam' }, last_sign_in_at: '2026-10-20T00:00:00Z' })

const QUICK_LINKS_KEY = 'myargus:quick-links'

let server: ReturnType<typeof createFakeQuickLinksServer>

function useServer(options?: FakeQuickLinksServerOptions) {
  server = createFakeQuickLinksServer('user-1', options)
  mockSchema.mockImplementation((name) => server.client.schema(name))
  return server
}

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value })
}

beforeEach(() => {
  useServer()
  setOnline(true)
})

afterEach(() => {
  localStorage.clear()
  setOnline(true)
})

describe('Home', () => {
  it('has one h1 and no profile card: the top bar avatar links to Profile now', () => {
    render(<Home session={SESSION} />)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Edit$/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Sam')).not.toBeInTheDocument()
  })

  it('launches every app as a tile with an icon, name and description', () => {
    const { container } = render(<Home session={SESSION} />)
    const grid = container.querySelector('[data-slot="app-tile-grid"]')
    expect(grid).not.toBeNull()
    for (const [name, href] of [
      ['Read', 'https://example.invalid/reader/'],
      ['Knowledge', 'https://example.invalid/knowledge/'],
      ['Briefings', 'https://example.invalid/briefings/'],
      ['Jobs', 'https://example.invalid/jobs/'],
      ['Sample', 'https://budget.example.invalid/'],
      ['Stockade', 'https://stockade.example.invalid/'],
      ['Ops hub', 'https://ops.example.invalid/'],
      ['Mail', 'https://mail.example.invalid/'],
      ['Watchtower', 'https://watchtower.example.invalid/'],
    ]) {
      const link = screen.getByRole('link', { name: new RegExp(`^${name}`) })
      expect(link).toHaveAttribute('href', href)
      expect(link.querySelector('[data-slot="app-tile-grid-icon"]')).not.toBeNull()
      expect(link.querySelector('[data-slot="app-tile-grid-name"]')?.textContent).toBe(name)
      expect(link.querySelector('[data-slot="app-tile-grid-description"]')?.textContent?.length).toBeGreaterThan(0)
    }
  })

  it('shows the quick links the owner saved on this device', async () => {
    localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify([{ id: 'a', label: 'Grafana', href: 'https://grafana.example' }]))
    render(<Home session={SESSION} />)
    expect(screen.getByRole('link', { name: 'Grafana' })).toHaveAttribute('href', 'https://grafana.example')
    await waitFor(() => expect(server.rows).toHaveLength(1))
  })

  it('merges links from another device with the local list without duplicates', async () => {
    server.rows.push(
      { id: 'server-1', user_id: 'user-1', label: 'Docs', href: 'https://docs.example', created_at: '2026-11-01T00:00:00Z' },
      { id: 'server-2', user_id: 'user-1', label: 'Grafana', href: 'https://grafana.example', created_at: '2026-11-01T00:01:00Z' },
    )
    localStorage.setItem(
      QUICK_LINKS_KEY,
      JSON.stringify([
        { id: 'local-1', label: 'Grafana (this device)', href: 'https://grafana.example' },
        { id: 'local-2', label: 'Wiki', href: 'https://wiki.example' },
      ]),
    )

    render(<Home session={SESSION} />)

    expect(await screen.findByRole('link', { name: 'Docs' })).toHaveAttribute('href', 'https://docs.example')
    expect(screen.getByRole('link', { name: 'Grafana' })).toHaveAttribute('href', 'https://grafana.example')
    expect(screen.getByRole('link', { name: 'Wiki' })).toHaveAttribute('href', 'https://wiki.example')
    expect(screen.getAllByRole('link', { name: /Grafana/ })).toHaveLength(1)
    await waitFor(() => expect(server.rows).toHaveLength(3))
    expect(server.rows.map((row) => row.href).sort()).toEqual([
      'https://docs.example',
      'https://grafana.example',
      'https://wiki.example',
    ])
  })

  it('adds a quick link and keeps it on the server and the device', async () => {
    render(<Home session={SESSION} />)
    await userEvent.click(screen.getByRole('button', { name: '+ Add' }))
    await userEvent.type(screen.getByLabelText('Label'), 'Docs')
    await userEvent.type(screen.getByLabelText('URL'), 'https://docs.example')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByRole('link', { name: 'Docs' })).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(QUICK_LINKS_KEY)!)).toMatchObject([{ label: 'Docs', href: 'https://docs.example' }])
    await waitFor(() => expect(server.rows).toMatchObject([{ label: 'Docs', href: 'https://docs.example' }]))
  })

  it('shows a link added on one device on a second signed-in device', async () => {
    const first = render(<Home session={SESSION} />)
    await userEvent.click(screen.getByRole('button', { name: '+ Add' }))
    await userEvent.type(screen.getByLabelText('Label'), 'Docs')
    await userEvent.type(screen.getByLabelText('URL'), 'https://docs.example')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(server.rows).toHaveLength(1))
    first.unmount()

    // A second device starts with an empty local cache.
    localStorage.clear()
    render(<Home session={SESSION} />)
    expect(await screen.findByRole('link', { name: 'Docs' })).toHaveAttribute('href', 'https://docs.example')
  })

  it('removes a quick link from the device and the server', async () => {
    localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify([{ id: 'a', label: 'Grafana', href: 'https://grafana.example' }]))
    server.rows.push({
      id: 'a',
      user_id: 'user-1',
      label: 'Grafana',
      href: 'https://grafana.example',
      created_at: '2026-11-01T00:00:00Z',
    })
    render(<Home session={SESSION} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }))
    expect(screen.queryByRole('link', { name: 'Grafana' })).not.toBeInTheDocument()
    expect(localStorage.getItem(QUICK_LINKS_KEY)).toBe('[]')
    await waitFor(() => expect(server.rows).toEqual([]))
  })

  it('shows the last known links while offline, then syncs when back online', async () => {
    setOnline(false)
    server.rows.push({
      id: 'server-1',
      user_id: 'user-1',
      label: 'Docs',
      href: 'https://docs.example',
      created_at: '2026-11-01T00:00:00Z',
    })
    localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify([{ id: 'a', label: 'Grafana', href: 'https://grafana.example' }]))

    render(<Home session={SESSION} />)

    expect(screen.getByRole('link', { name: 'Grafana' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Docs' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/offline/i)
    expect(server.calls.select).toBe(0)

    setOnline(true)
    window.dispatchEvent(new Event('online'))

    expect(await screen.findByRole('link', { name: 'Docs' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Grafana' })).toBeInTheDocument()
  })

  it('keeps working from local links when the shell schema is not exposed yet', async () => {
    useServer({ error: { code: 'PGRST106', message: 'Invalid schema: shell' } })
    localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify([{ id: 'a', label: 'Grafana', href: 'https://grafana.example' }]))

    render(<Home session={SESSION} />)

    expect(screen.getByRole('link', { name: 'Grafana' })).toBeInTheDocument()
    await waitFor(() => expect(server.calls.select).toBe(1))
    expect(screen.getByRole('link', { name: 'Grafana' })).toBeInTheDocument()
  })
})
