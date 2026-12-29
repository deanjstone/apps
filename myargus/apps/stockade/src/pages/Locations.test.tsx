import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Locations from './Locations'
import type { Location } from '../lib/types'
import { auth, calledWith, queriesWith, queue, resetSupabase, respond } from '../test/supabaseFake'

vi.mock('../lib/supabase', async () => (await import('../test/supabaseFake')).supabaseModule)

// Characterization tests: pin the locations page against a faked
// Supabase query builder.

function location(id: string, name: string, parentId: string | null = null, icon: string | null = null): Location {
  return { id, user_id: 'user-1', name, parent_id: parentId, icon, created_at: '2026-01-01' }
}

const HOUSE = location('l1', 'House', null, '🏠')
const KITCHEN = location('l2', 'Kitchen', 'l1')
const PANTRY = location('l3', 'Pantry', 'l2')
const GARAGE = location('l4', 'Garage')

function rowFor(name: string) {
  return screen.getByText(name, { selector: '[data-slot="card-list-item-title"]' }).closest('[data-slot="card-list-item"]') as HTMLElement
}

function listedNames() {
  return Array.from(document.querySelectorAll('[data-slot="card-list-item-title"]')).map(p => p.textContent)
}

async function renderLoaded(locations: Location[] = [HOUSE, KITCHEN, PANTRY, GARAGE]) {
  respond('locations', { data: locations })
  render(<Locations />)
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
}

beforeEach(() => {
  resetSupabase()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Locations list', () => {
  it('renders the tree depth-first, indenting children and naming their parent', async () => {
    await renderLoaded()

    expect(listedNames()).toEqual(['House', 'Kitchen', 'Pantry', 'Garage'])
    expect(rowFor('House').style.marginLeft).toBe('0rem')
    expect(rowFor('Pantry').style.marginLeft).toBe('3rem')
    expect(within(rowFor('Pantry')).getByText('Kitchen')).toBeTruthy()
    expect(within(rowFor('House')).getByText('🏠')).toBeTruthy()
    expect(within(rowFor('Garage')).getByText('📍')).toBeTruthy()
  })

  it('shows Loading… first, then the empty state', async () => {
    let finish: (value: { data: Location[] }) => void = () => {}
    respond('locations', new Promise(resolve => { finish = resolve }))
    render(<Locations />)
    expect(screen.getByText('Loading…')).toBeTruthy()

    await act(async () => finish({ data: [] }))

    expect(screen.getByText('No locations yet. Add your first one.')).toBeTruthy()
  })

  it('shows the load error', async () => {
    respond('locations', { error: { message: 'JWT expired' } })
    render(<Locations />)

    expect(await screen.findByText('JWT expired')).toBeTruthy()
  })
})

describe('Locations form', () => {
  it('creates a top-level location, trimming fields and nulling blanks', async () => {
    await renderLoaded([GARAGE])
    queue('locations', { data: location('l9', 'Shed') })

    fireEvent.click(screen.getByRole('button', { name: '+ Add location' }))
    expect(document.activeElement).toBe(screen.getByLabelText('Name *'))
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: ' Shed ' } })
    fireEvent.change(screen.getByLabelText('Icon'), { target: { value: '   ' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))

    expect(calledWith(queriesWith('locations', 'insert')[0], 'insert')).toEqual([{ user_id: 'user-1', name: 'Shed', parent_id: null, icon: null }])
    expect(listedNames()).toEqual(['Garage', 'Shed'])
    expect(screen.queryByLabelText('Name *')).toBeNull()
  })

  it('creates a child location under the chosen parent', async () => {
    await renderLoaded([HOUSE])
    queue('locations', { data: location('l9', 'Attic', 'l1', '📦') })

    fireEvent.click(screen.getByRole('button', { name: '+ Add location' }))
    expect(Array.from((screen.getByLabelText('Parent location') as HTMLSelectElement).options).map(o => o.textContent))
      .toEqual(['— none (top level) —', '🏠 House'])
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Attic' } })
    fireEvent.change(screen.getByLabelText('Parent location'), { target: { value: 'l1' } })
    fireEvent.change(screen.getByLabelText('Icon'), { target: { value: '📦' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))

    expect(calledWith(queriesWith('locations', 'insert')[0], 'insert')).toEqual([{ user_id: 'user-1', name: 'Attic', parent_id: 'l1', icon: '📦' }])
    expect(within(rowFor('Attic')).getByText('House')).toBeTruthy()
  })

  it('edits a location prefilled from the row, leaving itself out of the parent options', async () => {
    await renderLoaded([HOUSE, GARAGE])
    queue('locations', { data: { ...GARAGE, name: 'Carport', parent_id: 'l1' } })

    fireEvent.click(within(rowFor('Garage')).getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('heading', { name: 'Edit location' })).toBeTruthy()
    expect((screen.getByLabelText('Name *') as HTMLInputElement).value).toBe('Garage')
    expect(Array.from((screen.getByLabelText('Parent location') as HTMLSelectElement).options).map(o => o.value))
      .toEqual(['', 'l1'])
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Carport' } })
    fireEvent.change(screen.getByLabelText('Parent location'), { target: { value: 'l1' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))

    const update = queriesWith('locations', 'update')[0]
    expect(calledWith(update, 'update')).toEqual([{ name: 'Carport', parent_id: 'l1', icon: null }])
    expect(calledWith(update, 'eq')).toEqual(['id', 'l4'])
    expect(listedNames()).toEqual(['House', 'Carport'])
  })

  // : picking a descendant as the parent would write a cycle.
  it('leaves the edited location and its whole subtree out of the parent options', async () => {
    await renderLoaded()

    fireEvent.click(within(rowFor('House')).getByRole('button', { name: 'Edit' }))

    expect(Array.from((screen.getByLabelText('Parent location') as HTMLSelectElement).options).map(o => o.value))
      .toEqual(['', 'l4'])
  })

  it('lists rows already caught in a parent cycle, with their children, and lets one be moved out of it', async () => {
    const LOOPED_HOUSE = { ...HOUSE, parent_id: 'l2' }
    await renderLoaded([LOOPED_HOUSE, KITCHEN, PANTRY, GARAGE])

    expect(listedNames()).toEqual(['House', 'Kitchen', 'Pantry', 'Garage'])
    expect(rowFor('House').style.marginLeft).toBe('0rem')
    expect(within(rowFor('House')).getByText('Kitchen')).toBeTruthy()

    queue('locations', { data: HOUSE })
    fireEvent.click(within(rowFor('House')).getByRole('button', { name: 'Edit' }))
    expect(Array.from((screen.getByLabelText('Parent location') as HTMLSelectElement).options).map(o => o.value))
      .toEqual(['', 'l4'])
    fireEvent.change(screen.getByLabelText('Parent location'), { target: { value: '' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))

    expect(calledWith(queriesWith('locations', 'update')[0], 'update')).toEqual([{ name: 'House', parent_id: null, icon: '🏠' }])
    expect(listedNames()).toEqual(['House', 'Kitchen', 'Pantry', 'Garage'])
    expect(within(rowFor('House')).queryByText('Kitchen')).toBeNull()
  })

  it.each(['insert', 'update'])('keeps the form open and shows the error when the %s fails', async (method) => {
    await renderLoaded([GARAGE])
    queue('locations', { error: { message: 'new row violates row-level security policy' } })

    if (method === 'insert') fireEvent.click(screen.getByRole('button', { name: '+ Add location' }))
    else fireEvent.click(within(rowFor('Garage')).getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Shed' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))

    expect(screen.getByText('new row violates row-level security policy')).toBeTruthy()
    expect(screen.getByLabelText('Name *')).toBeTruthy()
  })

  it('refuses to insert without a signed-in user', async () => {
    auth.getUser.mockResolvedValue({ data: { user: null } })
    await renderLoaded([])

    fireEvent.click(screen.getByRole('button', { name: '+ Add location' }))
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Shed' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))

    expect(screen.getByText('Not signed in')).toBeTruthy()
    expect(queriesWith('locations', 'insert')).toHaveLength(0)
  })

  it('cancel closes and resets the form', async () => {
    await renderLoaded([GARAGE])

    fireEvent.click(within(rowFor('Garage')).getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Name *')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '+ Add location' }))
    expect((screen.getByLabelText('Name *') as HTMLInputElement).value).toBe('')
  })
})

describe('Locations delete', () => {
  it('deletes by id after confirming and drops the row', async () => {
    await renderLoaded([HOUSE, GARAGE])

    await act(async () => fireEvent.click(within(rowFor('Garage')).getByRole('button', { name: 'Delete' })))

    expect(window.confirm).toHaveBeenCalledWith('Delete this location?')
    expect(calledWith(queriesWith('locations', 'delete')[0], 'eq')).toEqual(['id', 'l4'])
    expect(listedNames()).toEqual(['House'])
  })

  it('hides the children of a deleted parent from the list until the next load', async () => {
    await renderLoaded([HOUSE, KITCHEN, GARAGE])

    await act(async () => fireEvent.click(within(rowFor('House')).getByRole('button', { name: 'Delete' })))

    expect(listedNames()).toEqual(['Garage'])
  })

  it('does nothing when the confirm is declined', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    await renderLoaded([GARAGE])

    await act(async () => fireEvent.click(within(rowFor('Garage')).getByRole('button', { name: 'Delete' })))

    expect(queriesWith('locations', 'delete')).toHaveLength(0)
  })

  it('keeps the row and shows the error when the delete fails', async () => {
    await renderLoaded([GARAGE])
    queue('locations', { error: { message: 'violates foreign key constraint' } })

    await act(async () => fireEvent.click(within(rowFor('Garage')).getByRole('button', { name: 'Delete' })))

    expect(screen.getByText('violates foreign key constraint')).toBeTruthy()
    expect(listedNames()).toEqual(['Garage'])
  })
})
