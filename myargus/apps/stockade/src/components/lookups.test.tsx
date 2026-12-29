import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { act } from 'react'
import { CategorySelect, LocationSelect, useLookups } from './lookups'
import type { Category, Location } from '../lib/types'
import { resetSupabase, respond } from '../test/supabaseFake'

vi.mock('../lib/supabase', async () => (await import('../test/supabaseFake')).supabaseModule)

// Characterization tests: pin the shared location/category pickers.

function location(id: string, name: string, parentId: string | null = null): Location {
  return { id, user_id: 'user-1', name, parent_id: parentId, icon: null, created_at: '2026-01-01' }
}

function category(id: string, name: string, type: Category['type']): Category {
  return { id, user_id: 'user-1', name, type, created_at: '2026-01-01' }
}

function optionLabels(select: HTMLElement) {
  return Array.from((select as HTMLSelectElement).options).map(o => o.textContent)
}

beforeEach(() => {
  resetSupabase()
})

afterEach(() => {
  cleanup()
})

describe('useLookups', () => {
  function Probe() {
    const { locations, categories } = useLookups()
    return <p>{`${locations.map(l => l.name).join(',')}|${categories.map(c => c.name).join(',')}`}</p>
  }

  it('loads locations and categories together', async () => {
    respond('locations', { data: [location('l1', 'Garage')] })
    respond('categories', { data: [category('c1', 'Tools', 'item')] })
    render(<Probe />)

    expect(await screen.findByText('Garage|Tools')).toBeTruthy()
  })

  it('ignores the result once unmounted', async () => {
    let finish: (value: { data: Location[] }) => void = () => {}
    respond('locations', new Promise(resolve => { finish = resolve }))
    const { unmount } = render(<Probe />)
    unmount()

    await act(async () => finish({ data: [location('l1', 'Garage')] }))
    expect(screen.queryByText(/Garage/)).toBeNull()
  })
})

describe('CategorySelect', () => {
  const categories = [
    category('c1', 'Tools', 'item'),
    category('c2', 'Dairy', 'product'),
    category('c3', 'Cleaning', 'both'),
  ]

  it('offers none plus the categories for its filter, including both-type ones', () => {
    render(<CategorySelect id="cat" value="" onChange={() => {}} categories={categories} filter="item" />)

    expect(optionLabels(screen.getByRole('combobox'))).toEqual(['— none —', 'Tools', 'Cleaning'])
  })

  it('reports the chosen id', () => {
    const onChange = vi.fn()
    render(<CategorySelect id="cat" value="" onChange={onChange} categories={categories} filter="product" />)

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'c2' } })

    expect(onChange).toHaveBeenCalledWith('c2')
  })
})

describe('LocationSelect', () => {
  it('lists locations as an indented tree and reports the chosen id', () => {
    const onChange = vi.fn()
    render(
      <LocationSelect
        id="loc"
        value=""
        onChange={onChange}
        locations={[location('l2', 'Shelf', 'l1'), location('l1', 'Garage')]}
      />,
    )

    expect(optionLabels(screen.getByRole('combobox'))).toEqual(['— none —', 'Garage', ' '.repeat(4) + '└ Shelf'])
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'l2' } })
    expect(onChange).toHaveBeenCalledWith('l2')
  })
  // : Items and Products pick locations through this select.
  it('still offers locations caught in a parent cycle', () => {
    render(
      <LocationSelect
        id="loc"
        value=""
        onChange={() => {}}
        locations={[location('l1', 'Garage', 'l2'), location('l2', 'Shelf', 'l1')]}
      />,
    )

    expect(optionLabels(screen.getByRole('combobox'))).toEqual(['— none —', 'Garage', ' '.repeat(4) + '└ Shelf'])
  })
})
