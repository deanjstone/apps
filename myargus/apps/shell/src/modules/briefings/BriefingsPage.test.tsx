import './test/stub-animations'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { appUrl } from '@/lib/links'
import BriefingsPage from './BriefingsPage'
import type { Briefing } from './lib/briefings'
import { createFakeHub } from './test/fake-hub'

const API = 'https://ops.example/api'

function day(date: string, overrides: Partial<Briefing> = {}): Briefing {
  return {
    date,
    ops: [
      { section: 'prs', title: 'issue briefings API', url: 'https://github.com/example-owner/private-repo/pull/1', detail: 'CI green' },
      { section: 'issues-filed', title: 'issue tidy inbox', url: 'https://github.com/example-owner/private-repo/issues/1', detail: null },
      { section: 'lint', title: 'MEMORY/big.md is over 4 KB', url: null, detail: null },
      { section: 'issues-mirrored', title: 'issue Briefings API', url: null, detail: null },
    ],
    news: '## AI news\n\n- A **model** shipped',
    memories: [
      { memory_id: 'mem-1', title: 'Prefer pnpm for personal projects', file: 'MEMORY/prefer-pnpm.md', state: 'pending' },
      { memory_id: 'mem-2', title: 'Squash-merge own PRs', file: 'MEMORY/squash-merge.md', state: 'pending' },
    ],
    created_at: `${date}T19:30:00.000Z`,
    updated_at: `${date}T19:30:00.000Z`,
    ...overrides,
  }
}

afterEach(() => {
  localStorage.clear()
})

function LocationProbe() {
  const { pathname, search } = useLocation()
  return <span data-testid="location">{`${pathname}${search}`}</span>
}

// The page runs inside the shell's router at /briefings; the probe shows where the router is.
function renderPage(props: { apiUrl: string | null; fetchImpl?: typeof fetch }, entry = '/briefings') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Link to="/briefings">Briefings tab</Link>
      <BriefingsPage {...props} />
      <LocationProbe />
    </MemoryRouter>,
  )
}

const where = () => screen.getByTestId('location').textContent

describe('Briefings page', () => {
  it('says so when the API URL is not configured', () => {
    renderPage({ apiUrl: null })

    expect(screen.getByRole('heading', { level: 1, name: 'Briefings' })).toBeInTheDocument()
    expect(screen.getByText(/briefings api not configured/i)).toBeInTheDocument()
    expect(screen.getByText(/VITE_BRIEFINGS_API_URL/)).toBeInTheDocument()
  })

  it("points the unconfigured notice at the ops hub's browser API from the registry", () => {
    renderPage({ apiUrl: null })

    expect(screen.getByText(`${appUrl('ops')}api`)).toBeInTheDocument()
  })

  it("shows today's briefing action first: Do today, then memories, problems, in flight, overnight and news", async () => {
    const hub = createFakeHub([day('2026-10-22'), day('2026-10-21')])
    renderPage({ apiUrl: API, fetchImpl: hub.fetch })

    await screen.findByRole('region', { name: 'Do today' })
    const article = within(screen.getByRole('article'))
    const outline = article.getAllByRole('heading').map((heading) => heading.textContent)
    expect(outline.slice(0, 2)).toEqual(['22 Oct 2026', 'Do today'])
    const triggers = article.getAllByRole('button').filter((button) => button.hasAttribute('aria-expanded')).map((button) => button.textContent)
    expect(triggers.map((text) => text?.match(/^(New memories|Problems|In flight|Overnight|News)/)?.[1])).toEqual(['New memories', 'Problems', 'In flight', 'Overnight', 'News'])
    expect(screen.getByRole('heading', { level: 1, name: /22 Oct 2026/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /New memories/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('MEMORY/big.md is over 4 KB')).toBeInTheDocument()
  })

  it('lists the last 14 days without a to-review count and opens another day', async () => {
    const hub = createFakeHub([day('2026-10-22'), day('2026-10-21', { ops: [], memories: [] })])
    const user = userEvent.setup()
    renderPage({ apiUrl: API, fetchImpl: hub.fetch })

    const nav = await screen.findByRole('navigation', { name: /last 14 days/i })
    expect(within(nav).getAllByRole('link')).toHaveLength(2)
    expect(within(nav).getByRole('link', { name: /22 Oct/ })).toHaveTextContent('4 items')
    expect(within(nav).getByRole('link', { name: /22 Oct/ })).not.toHaveTextContent(/to review/i)

    await user.click(within(nav).getByRole('link', { name: /21 Oct/ }))

    await screen.findByRole('heading', { level: 1, name: /21 Oct 2026/ })
    expect(where()).toBe('/briefings?date=2026-10-21')
    expect(hub.calls.some((call) => call.path === '/briefings/2026-10-21')).toBe(true)
  })

  it.each(['/briefings?date=2026-10-21', '/briefings/?date=2026-10-21'])('opens the day named in ?date= at %s', async (entry) => {
    const hub = createFakeHub([day('2026-10-22'), day('2026-10-21')])
    renderPage({ apiUrl: API, fetchImpl: hub.fetch }, entry)

    await screen.findByRole('heading', { level: 1, name: /21 Oct 2026/ })
  })

  it('says so when there is no briefing yet', async () => {
    const hub = createFakeHub([])
    renderPage({ apiUrl: API, fetchImpl: hub.fetch })

    expect(await screen.findByText(/no briefings yet/i)).toBeInTheDocument()
    expect(screen.getByText(/the hub keeps the last 14/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Briefings' })).toBeInTheDocument()
  })

  it('shows skeletons while the briefing and the days load', async () => {
    const hub = createFakeHub([day('2026-10-22')])
    renderPage({ apiUrl: API, fetchImpl: hub.fetch })

    const loading = screen.getAllByRole('status')
    expect(loading).toHaveLength(2)
    expect(loading[0]).toHaveTextContent('Loading briefing…')
    expect(loading[0].querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0)
    await screen.findByRole('heading', { level: 1, name: /22 Oct 2026/ })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows the Access hint when the session is not accepted', async () => {
    const fetchImpl = (async () => new Response('{}', { status: 403 })) as typeof fetch
    renderPage({ apiUrl: API, fetchImpl: fetchImpl })

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/cloudflare access/i)
    expect(within(alert).getByRole('link', { name: /ops\.example/ })).toHaveAttribute('href', 'https://ops.example')
  })

  describe('page', () => {
    it('draws no frame of its own: the shell supplies the header, tabs and switcher', async () => {
      const hub = createFakeHub([day('2026-10-22')])
      renderPage({ apiUrl: API, fetchImpl: hub.fetch })
      await screen.findByRole('heading', { level: 1, name: /22 Oct 2026/ })

      expect(document.querySelector('[data-slot="app-shell"]')).toBeNull()
      expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull()
    })

    it('switches between the briefing and the 14 days with an in-page control, not a link', async () => {
      const hub = createFakeHub([day('2026-10-22'), day('2026-10-21')])
      const user = userEvent.setup()
      renderPage({ apiUrl: API, fetchImpl: hub.fetch })
      await screen.findByRole('heading', { level: 1, name: /22 Oct 2026/ })

      const control = screen.getByRole('group', { name: 'View' })
      const briefingButton = within(control).getByRole('button', { name: 'Briefing' })
      const daysButton = within(control).getByRole('button', { name: 'Days' })
      expect(briefingButton).toHaveAttribute('aria-pressed', 'true')
      expect(daysButton).toHaveAttribute('aria-pressed', 'false')
      expect(document.querySelector('[data-view="briefing"]')).not.toBeNull()

      await user.click(daysButton)

      expect(daysButton).toHaveAttribute('aria-pressed', 'true')
      expect(briefingButton).toHaveAttribute('aria-pressed', 'false')
      expect(document.querySelector('[data-view="days"]')).not.toBeNull()
      expect(where()).toBe('/briefings')

      await user.click(within(await screen.findByRole('navigation', { name: /last 14 days/i })).getByRole('link', { name: /21 Oct/ }))

      await screen.findByRole('heading', { level: 1, name: /21 Oct 2026/ })
      expect(document.querySelector('[data-view="briefing"]')).not.toBeNull()
    })

    it('the Briefings tab returns to the latest day', async () => {
      const hub = createFakeHub([day('2026-10-22'), day('2026-10-21')])
      const user = userEvent.setup()
      renderPage({ apiUrl: API, fetchImpl: hub.fetch }, '/briefings?date=2026-10-21')
      await screen.findByRole('heading', { level: 1, name: /21 Oct 2026/ })

      await user.click(screen.getByRole('link', { name: 'Briefings tab' }))

      await screen.findByRole('heading', { level: 1, name: /22 Oct 2026/ })
      expect(where()).toBe('/briefings')
      expect(hub.calls.at(-1)?.path).toBe('/briefings/latest')
    })
  })

  describe('memory review', () => {
    async function openMemories(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole('button', { name: /New memories/ }))
    }

    it('treats an undecided memory as kept with Edit and Delete, and no Keep button', async () => {
      const hub = createFakeHub([day('2026-10-22')])
      const user = userEvent.setup()
      renderPage({ apiUrl: API, fetchImpl: hub.fetch })

      await openMemories(user)
      const card = (await screen.findByText('Prefer pnpm for personal projects')).closest('li') as HTMLElement
      expect(within(card).getByText('Kept')).toBeInTheDocument()
      expect(within(card).queryByText(/awaiting review/i)).toBeNull()
      expect(within(card).getByRole('button', { name: 'Edit' })).toBeInTheDocument()
      expect(within(card).getByRole('button', { name: 'Delete' })).toBeInTheDocument()
      expect(within(card).queryByRole('button', { name: 'Keep' })).toBeNull()
    })

    it('Delete queues a delete correction and shows Keep to undo it', async () => {
      const hub = createFakeHub([day('2026-10-22')])
      const user = userEvent.setup()
      renderPage({ apiUrl: API, fetchImpl: hub.fetch })

      await openMemories(user)
      const card = (await screen.findByText('Prefer pnpm for personal projects')).closest('li') as HTMLElement
      await user.click(within(card).getByRole('button', { name: 'Delete' }))

      await within(card).findByText(/delete queued/i)
      expect(within(card).getByRole('button', { name: 'Keep' })).toBeInTheDocument()
      expect(hub.corrections).toHaveLength(1)
      expect(hub.corrections[0]).toMatchObject({ memory_id: 'mem-1', action: 'delete', device: 'pwa', applied_at: null })
      expect(hub.calls.at(-1)).toMatchObject({
        method: 'POST',
        path: '/briefings/2026-10-22/corrections',
        body: { memory_id: 'mem-1', action: 'delete' },
      })
      expect(screen.getByRole('link', { name: /22 Oct/ })).toHaveTextContent('4 items')
      expect(screen.getByRole('link', { name: /22 Oct/ })).not.toHaveTextContent(/to review/i)
    })

    it('Keep undoes a queued delete and hides Keep again', async () => {
      const hub = createFakeHub([day('2026-10-22')])
      const user = userEvent.setup()
      renderPage({ apiUrl: API, fetchImpl: hub.fetch })

      await openMemories(user)
      const card = (await screen.findByText('Squash-merge own PRs')).closest('li') as HTMLElement
      await user.click(within(card).getByRole('button', { name: 'Delete' }))
      await within(card).findByText(/delete queued/i)
      await user.click(within(card).getByRole('button', { name: 'Keep' }))

      await within(card).findByText('Kept')
      expect(within(card).queryByText(/delete queued/i)).toBeNull()
      expect(within(card).queryByRole('button', { name: 'Keep' })).toBeNull()
      expect(hub.corrections.at(-1)).toMatchObject({ memory_id: 'mem-2', action: 'keep' })
    })

    it('Edit sends the replacement text, cannot be saved empty, and Keep undoes it', async () => {
      const hub = createFakeHub([day('2026-10-22')])
      const user = userEvent.setup()
      renderPage({ apiUrl: API, fetchImpl: hub.fetch })

      await openMemories(user)
      const card = (await screen.findByText('Prefer pnpm for personal projects')).closest('li') as HTMLElement
      await user.click(within(card).getByRole('button', { name: 'Edit' }))
      const save = within(card).getByRole('button', { name: 'Save edit' })
      expect(save).toBeDisabled()
      await user.type(within(card).getByRole('textbox', { name: /replacement text/i }), 'Use pnpm, not npm')
      await user.click(save)

      await within(card).findByText(/edit queued/i)
      expect(hub.corrections[0]).toMatchObject({ memory_id: 'mem-1', action: 'edit', text: 'Use pnpm, not npm' })
      expect(within(card).queryByRole('textbox')).toBeNull()
      expect(within(card).getByRole('button', { name: 'Keep' })).toBeInTheDocument()

      await user.click(within(card).getByRole('button', { name: 'Keep' }))
      await within(card).findByText('Kept')
      expect(within(card).queryByRole('button', { name: 'Keep' })).toBeNull()
      expect(hub.corrections.at(-1)).toMatchObject({ memory_id: 'mem-1', action: 'keep' })
    })

    it('Cancel closes the editor without sending anything', async () => {
      const hub = createFakeHub([day('2026-10-22')])
      const user = userEvent.setup()
      renderPage({ apiUrl: API, fetchImpl: hub.fetch })

      await openMemories(user)
      const card = (await screen.findByText('Prefer pnpm for personal projects')).closest('li') as HTMLElement
      await user.click(within(card).getByRole('button', { name: 'Edit' }))
      await user.click(within(card).getByRole('button', { name: 'Cancel' }))

      expect(within(card).queryByRole('textbox')).toBeNull()
      expect(hub.corrections).toHaveLength(0)
    })

    it('shows the error and keeps the memory kept when the queue rejects the decision', async () => {
      const hub = createFakeHub([day('2026-10-22')])
      hub.failCorrections = true
      const user = userEvent.setup()
      renderPage({ apiUrl: API, fetchImpl: hub.fetch })

      await openMemories(user)
      const card = (await screen.findByText('Prefer pnpm for personal projects')).closest('li') as HTMLElement
      await user.click(within(card).getByRole('button', { name: 'Delete' }))

      expect(await within(card).findByRole('alert')).toHaveTextContent(/internal error/)
      await waitFor(() => expect(within(card).queryByText(/delete queued/i)).toBeNull())
      expect(within(card).getByText('Kept')).toBeInTheDocument()
      expect(within(card).queryByRole('button', { name: 'Keep' })).toBeNull()
    })

    it('shows the state a memory already has', async () => {
      const hub = createFakeHub([
        day('2026-10-22', {
          memories: [{ memory_id: 'mem-1', title: 'Old decision', file: 'MEMORY/old.md', state: 'delete' }],
        }),
      ])
      const user = userEvent.setup()
      renderPage({ apiUrl: API, fetchImpl: hub.fetch })

      await openMemories(user)
      const card = (await screen.findByText('Old decision')).closest('li') as HTMLElement
      expect(within(card).getByText(/delete queued/i)).toBeInTheDocument()
      expect(within(card).getByRole('button', { name: 'Keep' })).toBeInTheDocument()
    })
  })
})
