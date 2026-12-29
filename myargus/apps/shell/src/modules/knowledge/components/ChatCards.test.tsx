// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import ChatCards, { type ChatCardData } from './ChatCards'
import EntityCards from './EntityCards'

// issue (map issue): chats and entities are drawn with the frontend card-list:
// a counted group heading, then two-row cards that link to their page.

afterEach(cleanup)

const chat = (overrides: Partial<ChatCardData> = {}): ChatCardData => ({
  id: 'claude:a',
  title: 'Moshi SSH & Mosh terminal',
  source: 'claude',
  date: '2026-09-01T10:00:00Z',
  ...overrides,
})

const renderCards = (chats: ChatCardData[], props: Partial<React.ComponentProps<typeof ChatCards>> = {}) =>
  render(
    <MemoryRouter>
      <ChatCards heading="Results" chats={chats} {...props} />
    </MemoryRouter>
  )
const cards = () => Array.from(document.querySelectorAll<HTMLElement>('[data-slot="card-list-item"]'))
const slot = (card: HTMLElement, name: string) => card.querySelector<HTMLElement>(`[data-slot="card-list-item-${name}"]`)

describe('ChatCards', () => {
  it('draws a counted heading and one two-row card per chat, each a link to the chat', () => {
    renderCards([chat(), chat({ id: 'chatgpt:b', title: 'Second', source: 'chatgpt' })])

    const heading = screen.getByRole('heading', { name: /^Results\s*2$/ })
    expect(heading.querySelector('[data-slot="card-list-group-count"]')).toHaveTextContent('2')
    expect(cards()).toHaveLength(2)
    const first = screen.getByRole('link', { name: /Moshi SSH/ })
    expect(first).toHaveAttribute('href', '/chat/claude:a')
    expect(first).toHaveAttribute('data-slot', 'card-list-item')
    expect(first.querySelectorAll('[data-slot="card-list-item-row"]')).toHaveLength(2)
    expect(first).toHaveClass('min-h-11')
  })

  it('shows the source, date and similarity on the second row', () => {
    renderCards([chat({ similarity: 0.874 })])

    const card = cards()[0]
    expect(slot(card, 'status')).toHaveTextContent('Claude')
    expect(slot(card, 'check')).toHaveTextContent('87%')
    expect(slot(card, 'time')).toHaveTextContent('2026-09-01')
  })

  it('ranks a agent-memory hit instead of scoring it, and says where it came from', () => {
    renderCards([chat({ similarity: null, viaMemoryMcp: true, source: 'memory' })])

    expect(slot(cards()[0], 'check')).toHaveTextContent('ranked')
    expect(slot(cards()[0], 'branch')).toHaveTextContent('via agent-memory')
  })

  it('shows the excerpt, cut to one line, with all of it in the tooltip', () => {
    renderCards([chat({ detail: 'An excerpt that mentions the entity' })])

    const branch = slot(cards()[0], 'branch')!
    expect(branch).toHaveTextContent('An excerpt that mentions the entity')
    expect(within(branch).getByTitle('An excerpt that mentions the entity')).toBeInTheDocument()
  })

  it('draws a chat with no page yet as a plain card, not a link', () => {
    renderCards([chat({ remoteOnly: true })])

    expect(screen.queryByRole('link')).toBeNull()
    expect(cards()[0].tagName).toBe('DIV')
  })

  it('wraps a long title onto more lines instead of cutting it off, so the page never widens', () => {
    renderCards([chat({ title: 'x'.repeat(120) })])

    expect(slot(cards()[0], 'title')).toHaveClass('wrap-anywhere')
    expect(slot(cards()[0], 'title')).not.toHaveClass('truncate')
  })

  it('takes a heading level and a coloured dot for the timeline', () => {
    renderCards([chat()], { heading: '2026-09', headingLevel: 2, color: '#ff0000' })

    expect(screen.getByRole('heading', { level: 2, name: /^2026-09\s*1$/ })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="card-list-group-heading"] [style*="background-color"]')).not.toBeNull()
  })

  it('omits the source pill when asked, for a list of one source', () => {
    renderCards([chat()], { hideSource: true })

    expect(slot(cards()[0], 'status')).toBeNull()
  })
})

describe('EntityCards', () => {
  const entity = (id: string, overrides = {}) => ({ id, label: `Entity ${id}`, type: 'tool', aliases: [] as string[], mentionCount: 3, ...overrides })

  it('lists entities under a counted heading: type, aliases and how many chats mention each', () => {
    render(
      <MemoryRouter>
        <EntityCards entities={[entity('e1', { aliases: ['alpha', 'beta', 'gamma'] }), entity('e2', { mentionCount: 1 })]} />
      </MemoryRouter>
    )

    const heading = screen.getByRole('heading', { name: /^Entities\s*2$/ })
    expect(heading.querySelector('[data-slot="card-list-group-count"]')).toHaveTextContent('2')
    const first = screen.getByRole('link', { name: /Entity e1/ })
    expect(first).toHaveAttribute('href', '/entity/e1')
    expect(first.querySelectorAll('[data-slot="card-list-item-row"]')).toHaveLength(2)
    expect(slot(first, 'status')).toHaveTextContent('tool')
    expect(slot(first, 'branch')).toHaveTextContent('alpha, beta')
    expect(slot(first, 'time')).toHaveTextContent('3 chats')
    expect(slot(screen.getByRole('link', { name: /Entity e2/ }), 'time')).toHaveTextContent('1 chat')
  })
})
