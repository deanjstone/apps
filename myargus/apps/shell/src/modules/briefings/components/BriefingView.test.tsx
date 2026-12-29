import '../test/stub-animations'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Briefing, DigestItem } from '../lib/briefings'
import { BriefingView } from './BriefingView'

afterEach(() => localStorage.clear())

const item = (title: string, extra: Partial<DigestItem> = {}): DigestItem => ({ title, detail: null, url: null, group: null, done: false, action: null, ...extra })

const briefing = (overrides: Partial<Briefing> = {}): Briefing => ({
  date: '2026-11-25',
  ops: [
    { section: 'lint', title: 'Memory step: 2 errors', url: null, detail: null },
    { section: 'prs', title: 'issue Inbox ingest', url: 'https://github.com/example-owner/private-repo/pull/1', detail: null },
    ...Array.from({ length: 3 }, () => ({ section: 'sessions', title: 'Aquila tick (Local)', url: null, detail: null })),
    { section: 'issues-mirrored', title: 'issue', url: 'https://github.com/example-owner/private-repo/issues/1', detail: 'create: ISSUES/2026-11-24_issue_context-481_fix-vault-maintain.md' },
  ],
  news: '## 🎯 BLUF\n\n- **Claude Code 2.1.331** fixes MCP hangs\n\n## 🧰 T3\n\n- T3 on 5178',
  memories: [
    { memory_id: 'a', title: 'Prefer pnpm', file: 'MEMORY/a.md', state: 'pending' },
    { memory_id: 'b', title: 'Squash merge', file: 'MEMORY/b.md', state: 'keep' },
  ],
  digest: {
    built_at: '2026-11-24T20:07:00Z',
    sections: [
      {
        kind: 'needs-you',
        items: [
          item('Answer the BWS question', { group: 'BWS migration', action: { label: 'Reply on the issue', url: 'https://github.com/example-owner/private-repo/issues/1' } }),
          item('Rotate the BWS token', { group: 'BWS migration', action: { label: 'Open the runbook', url: 'https://github.com/example-owner/private-repo/issues/1' } }),
        ],
      },
      { kind: 'promotion-cards', items: [item('Promote myargus abc123', { action: { label: 'Approve on the hub', url: 'https://ops.example/card/1' } })] },
    ],
  },
  created_at: '2026-11-24T19:30:00.000Z',
  updated_at: '2026-11-24T19:30:00.000Z',
  ...overrides,
})

const decide = vi.fn().mockResolvedValue(null)
const show = (value: Briefing) => render(<BriefingView briefing={value} onDecide={decide} />)
const trigger = (name: RegExp) => screen.getByRole('button', { name })

describe('action first', () => {
  it('puts Do today before every accordion section, with one recommended action per item', () => {
    show(briefing())
    const headings = screen.getAllByRole('heading').map((heading) => heading.textContent ?? '')
    expect(headings[0]).toMatch(/22 Oct|25 Nov/)
    expect(headings[1]).toBe('Do today')
    expect(headings.findIndex((text) => text.startsWith('New memories'))).toBeGreaterThan(1)

    const today = screen.getByRole('region', { name: 'Do today' })
    expect(within(today).getByRole('link', { name: 'Reply on the issue' })).toHaveAttribute('href', 'https://github.com/example-owner/private-repo/issues/1')
    expect(within(today).getByRole('link', { name: 'Approve on the hub' })).toHaveAttribute('href', 'https://ops.example/card/1')
    expect(within(today).queryByRole('link', { name: 'Review memories' })).toBeNull()
  })

  it('numbers the steps, shows the digest time in the display zone, and says how much is done', () => {
    show(briefing())
    const today = screen.getByRole('region', { name: 'Do today' })
    expect(within(today).getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByText('Digest built 20:07 UTC')).toBeInTheDocument()
    expect(within(today).getByText('0 of 3 done')).toBeInTheDocument()
    expect(within(today).getByRole('progressbar', { name: 'Done today' })).toHaveAttribute('aria-valuenow', '0')
  })

  it('groups related steps under the digest label, or under the repo when it has none', () => {
    show(briefing())
    const today = screen.getByRole('region', { name: 'Do today' })
    expect(within(today).getByRole('heading', { name: /BWS migration/ })).toBeInTheDocument()
  })

  it('shows five steps in a group and the rest behind "Show N more"', async () => {
    const many = Array.from({ length: 7 }, (_, index) => item(`Step ${index + 1}`, { group: 'Big group', action: { label: `Do ${index + 1}`, url: 'https://github.com/x/y/issues/1' } }))
    show(briefing({ memories: [], digest: { built_at: '2026-11-24T20:07:00Z', sections: [{ kind: 'needs-you', items: many }] } }))
    const today = screen.getByRole('region', { name: 'Do today' })
    expect(within(today).getAllByRole('listitem')).toHaveLength(5)
    await userEvent.click(within(today).getByRole('button', { name: 'Show 2 more' }))
    expect(within(today).getAllByRole('listitem')).toHaveLength(7)
  })

  it('says so, matter-of-factly, when nothing needs the owner', () => {
    show(briefing({ memories: [], digest: null }))
    expect(screen.getByText('Nothing needs you today.')).toBeInTheDocument()
  })

  it('works with no digest at all: memories do not add a Do today step', () => {
    show(briefing({ digest: undefined }))
    expect(screen.getByText('Nothing needs you today.')).toBeInTheDocument()
    expect(screen.getByText(/^Updated /)).toBeInTheDocument()
  })
})

describe('accordion sections', () => {
  it('opens what needs action and closes the rest (including new memories), each with a count and a one-line summary', () => {
    show(briefing())
    expect(trigger(/Problems/)).toHaveAttribute('aria-expanded', 'true')
    for (const name of [/New memories/, /In flight/, /Overnight/, /News/]) expect(trigger(name)).toHaveAttribute('aria-expanded', 'false')
    expect(trigger(/New memories/)).toHaveTextContent('2 added')
    expect(trigger(/Overnight/)).toHaveTextContent('3 sessions · 1 mirrored issue')
    expect(trigger(/News/)).toHaveTextContent('Claude Code 2.1.331 fixes MCP hangs')
    expect(screen.getByText('Memory step: 2 errors')).toBeInTheDocument()
  })

  it('opens the parts of a section that needs action, so no problem is hidden behind a second tap', () => {
    const value = briefing()
    value.digest!.sections.push({ kind: 'errors', items: [item('Slot 3 failed CI')] })
    show(value)
    expect(trigger(/^Errors/)).toHaveAttribute('aria-expanded', 'true')
    expect(trigger(/^Lint failures/)).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Slot 3 failed CI')).toBeInTheDocument()
    expect(screen.getByText('Memory step: 2 errors')).toBeInTheDocument()
  })

  it('opens a closed section on tap and remembers it on this device', async () => {
    const user = userEvent.setup()
    const first = show(briefing())
    await user.click(trigger(/In flight/))
    expect(trigger(/In flight/)).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'issue Inbox ingest' })).toBeInTheDocument()
    expect(localStorage.getItem('briefings:open:in-flight')).toBe('1')
    first.unmount()

    show(briefing())
    expect(trigger(/In flight/)).toHaveAttribute('aria-expanded', 'true')
  })

  it('keeps a section the owner closed closed, even though it needs action', async () => {
    const user = userEvent.setup()
    const first = show(briefing())
    await user.click(trigger(/Problems/))
    expect(localStorage.getItem('briefings:open:problems')).toBe('0')
    first.unmount()
    show(briefing())
    expect(trigger(/Problems/)).toHaveAttribute('aria-expanded', 'false')
  })

  it('collapses repeated sessions into one row with a count and tidies a mirrored-issue path', async () => {
    const user = userEvent.setup()
    show(briefing())
    await user.click(trigger(/Overnight/))
    await user.click(trigger(/Sessions/))
    expect(screen.getAllByText('Aquila tick (Local)')).toHaveLength(1)
    expect(screen.getByText('×3')).toBeInTheDocument()
    await user.click(trigger(/Mirrored issues/))
    expect(screen.getByText('issue · fix vault maintain')).toBeInTheDocument()
  })

  it('shows news by topic, the first topic open', async () => {
    const user = userEvent.setup()
    show(briefing())
    await user.click(trigger(/News/))
    expect(trigger(/BLUF/)).toHaveAttribute('aria-expanded', 'true')
    expect(trigger(/T3/)).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('Claude Code 2.1.331', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.getAllByText('T3 on 5178')).toHaveLength(1) // its summary line only: a closed topic renders no body
  })
})

describe('jump bar', () => {
  it('has a chip per section with its count, each a link to the section', () => {
    show(briefing())
    const bar = screen.getByRole('navigation', { name: 'Jump to a section' })
    expect(within(bar).getAllByRole('link').map((link) => link.textContent)).toEqual(['Do today3', 'New memories2', 'Problems1', 'In flight1', 'Overnight4', 'News2'])
    expect(within(bar).getByRole('link', { name: /Overnight/ })).toHaveAttribute('href', '#overnight')
    expect(bar).toHaveClass('sticky')
  })

  it('opens a closed section when its chip is tapped', async () => {
    const user = userEvent.setup()
    show(briefing())
    await user.click(within(screen.getByRole('navigation', { name: 'Jump to a section' })).getByRole('link', { name: /News/ }))
    expect(trigger(/News/)).toHaveAttribute('aria-expanded', 'true')
  })

  it('the New memories chip opens the closed memories section', async () => {
    const user = userEvent.setup()
    show(briefing())
    expect(trigger(/New memories/)).toHaveAttribute('aria-expanded', 'false')
    await user.click(within(screen.getByRole('navigation', { name: 'Jump to a section' })).getByRole('link', { name: /New memories/ }))
    expect(trigger(/New memories/)).toHaveAttribute('aria-expanded', 'true')
  })
})
