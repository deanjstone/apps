import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { role } from '../fixtures'
import { defaultSort } from '../lib/role-view'
import { RolesTable } from './RolesTable'

const ROLES = [
  role({ id: 'soon', title: 'Soon Role', agency: 'Alpha Agency', classification: 'G6-G7', closingDate: '2026-11-02', fitScore: 5 }),
  role({ id: 'unscored', title: 'Unscored Role', agency: 'Beta Agency', closingDate: '2026-11-10', fitScore: null }),
]

function stubViewport(narrow: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: narrow && query.includes('max-width'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  )
}

const renderRoles = (props: Partial<React.ComponentProps<typeof RolesTable>> = {}) =>
  render(<RolesTable roles={ROLES} today="2026-10-31" sort={defaultSort} selectedId={null} onSort={vi.fn()} onSelect={vi.fn()} {...props} />)

afterEach(() => {
  vi.unstubAllGlobals()
})

const cardFor = (title: string) => screen.getByRole('button', { name: title }).closest('[data-slot="card-list-item"]') as HTMLElement
const slot = (card: HTMLElement, name: string) => card.querySelector<HTMLElement>(`[data-slot="card-list-item-${name}"]`)

describe('roles on a narrow screen', () => {
  it('draws cards instead of the desktop table', () => {
    stubViewport(true)
    renderRoles()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(document.querySelectorAll('[data-slot="card-list-item"]')).toHaveLength(2)
  })

  it('groups the cards under an Open roles heading with the count', () => {
    stubViewport(true)
    renderRoles()
    const heading = screen.getByRole('heading', { name: /^Open roles\s*2$/ })
    expect(heading.querySelector('[data-slot="card-list-group-count"]')).toHaveTextContent('2')
  })

  it('shows fit, closing day, level, agency, status and the days left on two rows', () => {
    stubViewport(true)
    renderRoles()
    const card = cardFor('Soon Role')
    expect(card.querySelectorAll('[data-slot="card-list-item-row"]')).toHaveLength(2)
    expect(slot(card, 'title')).toHaveTextContent('Soon Role')
    expect(slot(card, 'status')).toHaveTextContent('5/5')
    expect(slot(card, 'title')).toHaveTextContent(/G6-G7 · Alpha Agency · discovered/)
    expect(slot(card, 'check')).toHaveTextContent(/Mon, 2 Nov · 2 days left/)
    expect(within(card).getByRole('link', { name: 'Open the listing for Soon Role' })).toHaveAttribute('href', ROLES[0].source)
    expect(slot(cardFor('Unscored Role'), 'status')).toHaveTextContent('Not scored')
  })

  it('wraps a long role title, and keeps the level and agency line out of the cramped second row', () => {
    stubViewport(true)
    renderRoles()
    const card = cardFor('Soon Role')
    const title = screen.getByRole('button', { name: 'Soon Role' })
    expect(title).toHaveClass('wrap-anywhere')
    expect(title).not.toHaveClass('truncate')
    expect(slot(card, 'branch')).toBeNull()
    expect(slot(card, 'title')).toContainElement(screen.getByText(/G6-G7 · Alpha Agency/))
  })

  it('gives the listing link a 44 px target on a phone', () => {
    stubViewport(true)
    renderRoles()
    const link = within(cardFor('Soon Role')).getByRole('link', { name: 'Open the listing for Soon Role' })
    expect(link).toHaveClass('size-11')
    expect(link).not.toHaveClass('size-7')
  })

  it('selects a role from its card and marks it current', async () => {
    stubViewport(true)
    const onSelect = vi.fn()
    renderRoles({ onSelect, selectedId: 'soon' })
    await userEvent.click(screen.getByRole('button', { name: 'Unscored Role' }))
    expect(onSelect).toHaveBeenCalledWith('unscored')
    expect(cardFor('Soon Role')).toHaveAttribute('aria-current', 'true')
    expect(cardFor('Unscored Role')).not.toHaveAttribute('aria-current')
  })

  it('sorts from a select and a direction button, since there are no column headers', async () => {
    stubViewport(true)
    const onSort = vi.fn()
    renderRoles({ onSort })
    const sortBy = screen.getByRole('combobox', { name: 'Sort by' })
    expect(sortBy).toHaveValue('closingDate')
    await userEvent.selectOptions(sortBy, 'fitScore')
    expect(onSort).toHaveBeenLastCalledWith('fitScore')
    await userEvent.click(screen.getByRole('button', { name: /Ascending|Descending/ }))
    expect(onSort).toHaveBeenLastCalledWith('closingDate')
  })

  it('keeps the desktop table where the screen is wide', () => {
    stubViewport(false)
    renderRoles()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Sort by' })).not.toBeInTheDocument()
  })
})
