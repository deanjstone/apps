import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Row } from '../lib/sections'
import { GroupedRows } from './GroupedRows'

const row = (key: string, title: string, extra: Partial<Row> = {}): Row => ({ key, title, detail: null, href: null, count: 1, done: false, ...extra })
const cards = () => Array.from(document.querySelectorAll<HTMLElement>('[data-slot="card-list-item"]'))

describe('GroupedRows', () => {
  it('draws one two-row card per row, and a heading with a count only when there is more than one group', () => {
    const { rerender } = render(<GroupedRows groups={[{ label: 'context', items: [row('a', 'issue', { detail: 'CI green' })] }]} />)
    expect(screen.queryByRole('heading')).toBeNull()
    expect(cards()).toHaveLength(1)

    rerender(
      <GroupedRows
        groups={[
          { label: 'context', items: [row('a', 'issue')] },
          { label: 'email', items: [row('b', 'issue'), row('c', 'issue')] },
        ]}
      />
    )
    expect(screen.getByRole('heading', { name: /^email\s*2$/ })).toBeInTheDocument()
  })

  it('makes a linked row a link at least 44px tall, a plain row a plain card, and refuses nothing it should not draw', () => {
    render(<GroupedRows groups={[{ label: 'x', items: [row('a', 'linked', { href: 'https://github.com/example-owner/private-repo/pull/1' }), row('b', 'plain')] }]} />)
    const link = screen.getByRole('link', { name: 'linked' })
    expect(link).toHaveClass('min-h-11')
    expect(screen.queryByRole('link', { name: 'plain' })).toBeNull()
  })

  it('wraps a long file name onto more lines instead of cutting it, so the page never widens', () => {
    const long = 'x_example_000000.md: moved to SOURCES/x_example_000000.md'
    render(<GroupedRows groups={[{ label: 'x', items: [row('a', long)] }]} />)
    expect(screen.getByText(long)).toHaveClass('wrap-anywhere')
    expect(screen.getByText(long)).not.toHaveClass('truncate')
  })

  it('shows a collapsed repeat as ×N', () => {
    render(<GroupedRows groups={[{ label: 'x', items: [row('a', 'Aquila tick (Local)', { count: 63 })] }]} />)
    expect(screen.getByText('×63')).toBeInTheDocument()
  })

  it('shows five rows, then the rest on "Show N more", and folds them back', async () => {
    const items = Array.from({ length: 8 }, (_, index) => row(`r${index}`, `row ${index + 1}`))
    const user = userEvent.setup()
    render(<GroupedRows groups={[{ label: 'x', items }]} />)
    expect(cards()).toHaveLength(5)
    await user.click(screen.getByRole('button', { name: 'Show 3 more' }))
    expect(cards()).toHaveLength(8)
    await user.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(cards()).toHaveLength(5)
  })
})
