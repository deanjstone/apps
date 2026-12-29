import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import Shopping from './Shopping'
import {
  auth, calledWith, queriesFor, queriesWith, queue, realtime, resetSupabase, respond,
} from '../test/supabaseFake'

vi.mock('../lib/supabase', async () => (await import('../test/supabaseFake')).supabaseModule)
vi.mock('../lib/realtime', async () => (await import('../test/supabaseFake')).realtimeModule)

// Characterization tests: pin the shopping list page against a faked
// Supabase query builder.

interface Entry {
  id: string
  user_id: string
  product_id: string
  quantity_needed: number
  completed_at: string | null
  created_at: string
  products: { name: string; unit: string | null; barcode: string | null }
}

function entry(id: string, name: string, overrides: Partial<Entry> = {}): Entry {
  return {
    id, user_id: 'user-1', product_id: `p-${id}`, quantity_needed: 1, completed_at: null,
    created_at: '2026-01-01', products: { name, unit: null, barcode: null },
    ...overrides,
  }
}

const MILK = entry('e1', 'Milk', { quantity_needed: 2, products: { name: 'Milk', unit: 'L', barcode: null } })
const BREAD = entry('e2', 'Bread')
const EGGS = entry('e3', 'Eggs', { completed_at: '2026-10-10T00:00:00Z', quantity_needed: 12 })

// Lists the entry loads (ordered by created_at) apart from the other shopping_list queries.
function loads() {
  return queriesFor('shopping_list').filter(q => calledWith(q, 'order') !== undefined)
}

async function renderLoaded(entries: Entry[] = [MILK, BREAD, EGGS]) {
  respond('shopping_list', q => (calledWith(q, 'order') ? { data: entries } : { data: null, error: null }))
  render(<Shopping />)
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
}

async function openAddForm(products: unknown = [{ id: 'p1', name: 'Milk', unit: 'L' }, { id: 'p2', name: 'Bread', unit: null }]) {
  respond('products', { data: products })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '+ Add item' })))
}

beforeEach(() => {
  resetSupabase()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Shopping list', () => {
  it('loads entries joined to their product, oldest first, split into pending and completed', async () => {
    await renderLoaded()

    expect(calledWith(loads()[0], 'select')).toEqual(['*, products(name, unit, barcode)'])
    expect(calledWith(loads()[0], 'order')).toEqual(['created_at', { ascending: true }])
    expect(screen.getByRole('heading', { name: /Shopping List/ }).textContent).toBe('Shopping List2')
    expect(screen.getByRole('checkbox', { name: 'Mark Milk complete' }).getAttribute('aria-checked')).toBe('false')
    expect((screen.getByRole('spinbutton', { name: 'Quantity for Milk' }) as HTMLInputElement).value).toBe('2')
    expect(screen.getByText('L')).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Mark Eggs pending' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Completed')).toBeTruthy()
    expect(screen.getByText('12')).toBeTruthy()
  })

  it('says No pending items when everything is completed', async () => {
    await renderLoaded([EGGS])

    expect(screen.getByText('No pending items.')).toBeTruthy()
  })

  it('shows Loading… first, then the empty state', async () => {
    let finish: (value: { data: Entry[] }) => void = () => {}
    respond('shopping_list', new Promise(resolve => { finish = resolve }))
    render(<Shopping />)
    expect(screen.getByText('Loading…')).toBeTruthy()

    await act(async () => finish({ data: [] }))

    expect(screen.getByText(/Your shopping list is empty/)).toBeTruthy()
    expect(screen.queryByText('Completed')).toBeNull()
  })

  it('shows the load error', async () => {
    respond('shopping_list', { error: { message: 'JWT expired' } })
    render(<Shopping />)

    expect(await screen.findByText('Failed to load shopping list: JWT expired')).toBeTruthy()
  })

  it('subscribes to the list and products and reloads on a change', async () => {
    await renderLoaded([MILK])
    expect(realtime.tables).toEqual(['shopping_list', 'products'])
    respond('shopping_list', { data: [MILK, BREAD] })

    await act(async () => realtime.onChange?.())

    expect(loads()).toHaveLength(2)
    expect(screen.getByRole('checkbox', { name: 'Mark Bread complete' })).toBeTruthy()
  })
})

describe('Shopping entry actions', () => {
  it('completes a pending entry with a timestamp, then reloads', async () => {
    vi.spyOn(Date.prototype, 'toISOString').mockReturnValue('2026-10-11T08:00:00.000Z')
    await renderLoaded()

    await act(async () => fireEvent.click(screen.getByRole('checkbox', { name: 'Mark Milk complete' })))

    const update = queriesWith('shopping_list', 'update')[0]
    expect(calledWith(update, 'update')).toEqual([{ completed_at: '2026-10-11T08:00:00.000Z' }])
    expect(calledWith(update, 'eq')).toEqual(['id', 'e1'])
    expect(loads()).toHaveLength(2)
  })

  it('reopens a completed entry from the keyboard', async () => {
    await renderLoaded()

    await act(async () => fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Mark Eggs pending' }), { key: ' ' }))
    await act(async () => fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Mark Eggs pending' }), { key: 'Tab' }))

    const updates = queriesWith('shopping_list', 'update')
    expect(updates).toHaveLength(1)
    expect(calledWith(updates[0], 'update')).toEqual([{ completed_at: null }])
  })

  it('logs a failed toggle and does not reload', async () => {
    await renderLoaded()
    queue('shopping_list', { error: { message: 'permission denied' } })

    await act(async () => fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Mark Milk complete' }), { key: 'Enter' }))

    expect(console.error).toHaveBeenCalledWith('Failed to update entry:', 'permission denied')
    expect(loads()).toHaveLength(1)
  })

  it('removes an entry by id, then reloads', async () => {
    await renderLoaded()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Remove Eggs' })))

    expect(calledWith(queriesWith('shopping_list', 'delete')[0], 'eq')).toEqual(['id', 'e3'])
    expect(loads()).toHaveLength(2)
  })

  it('logs a failed remove and does not reload', async () => {
    await renderLoaded()
    queue('shopping_list', { error: { message: 'permission denied' } })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Remove Milk' })))

    expect(console.error).toHaveBeenCalledWith('Failed to delete entry:', 'permission denied')
    expect(loads()).toHaveLength(1)
  })

  it('clears every completed entry for the signed-in user', async () => {
    await renderLoaded()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Clear completed' })))

    const clear = queriesWith('shopping_list', 'delete')[0]
    expect(calledWith(clear, 'eq')).toEqual(['user_id', 'user-1'])
    expect(calledWith(clear, 'not')).toEqual(['completed_at', 'is', null])
    expect(loads()).toHaveLength(2)
  })

  it('does not clear without a signed-in user', async () => {
    auth.getUser.mockResolvedValue({ data: { user: null } })
    await renderLoaded()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Clear completed' })))

    expect(queriesWith('shopping_list', 'delete')).toHaveLength(0)
  })

  it('logs a failed clear and does not reload', async () => {
    await renderLoaded()
    queue('shopping_list', { error: { message: 'permission denied' } })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Clear completed' })))

    expect(console.error).toHaveBeenCalledWith('Failed to clear completed:', 'permission denied')
    expect(loads()).toHaveLength(1)
  })
})

describe('Shopping quantity edits', () => {
  it('updates the row at once and saves only the last value, 600ms after typing stops', async () => {
    await renderLoaded()
    vi.useFakeTimers()
    const input = screen.getByRole('spinbutton', { name: 'Quantity for Milk' }) as HTMLInputElement

    fireEvent.change(input, { target: { value: '3' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    fireEvent.change(input, { target: { value: '4.5' } })
    expect(input.value).toBe('4.5')
    await act(async () => { await vi.advanceTimersByTimeAsync(599) })
    expect(queriesWith('shopping_list', 'update')).toHaveLength(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })

    const updates = queriesWith('shopping_list', 'update')
    expect(updates).toHaveLength(1)
    expect(calledWith(updates[0], 'update')).toEqual([{ quantity_needed: 4.5 }])
    expect(calledWith(updates[0], 'eq')).toEqual(['id', 'e1'])
  })

  it('never saves zero or a non-number', async () => {
    await renderLoaded()
    vi.useFakeTimers()
    const input = screen.getByRole('spinbutton', { name: 'Quantity for Milk' })

    fireEvent.change(input, { target: { value: '0' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    fireEvent.change(input, { target: { value: '' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })

    expect(queriesWith('shopping_list', 'update')).toHaveLength(0)
  })

  it('logs a failed save', async () => {
    await renderLoaded()
    vi.useFakeTimers()
    queue('shopping_list', { error: { message: 'permission denied' } })

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity for Milk' }), { target: { value: '3' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })

    expect(console.error).toHaveBeenCalledWith('Failed to update quantity:', 'permission denied')
  })

  it('drops a pending save when the page unmounts', async () => {
    await renderLoaded()
    vi.useFakeTimers()

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity for Milk' }), { target: { value: '3' } })
    cleanup()
    await vi.advanceTimersByTimeAsync(600)

    expect(queriesWith('shopping_list', 'update')).toHaveLength(0)
  })
})

describe('Shopping add form', () => {
  it('toggles open, loading products by name, and closed again', async () => {
    await renderLoaded()
    await openAddForm()

    expect(calledWith(queriesFor('products')[0], 'select')).toEqual(['id, name, unit'])
    expect(Array.from((screen.getByLabelText('Product') as HTMLSelectElement).options).map(o => o.textContent))
      .toEqual(['Select a product…', 'Milk (L)', 'Bread'])
    expect((screen.getByLabelText('Quantity') as HTMLInputElement).value).toBe('1')

    await act(async () => fireEvent.click(screen.getByRole('button', { name: '✕ Cancel' })))
    expect(screen.queryByLabelText('Product')).toBeNull()
  })

  it('shows Loading products… while the product query is in flight', async () => {
    await renderLoaded()
    respond('products', new Promise(() => {}))

    await act(async () => fireEvent.click(screen.getByRole('button', { name: '+ Add item' })))

    expect(screen.getByRole('option', { name: 'Loading products…' })).toBeTruthy()
  })

  it.each([
    ['an error', { error: { message: 'boom' } }, 'Failed to load products'],
    ['no data', { data: null }, 'Failed to load products'],
    ['no products', { data: [] }, 'No products found'],
  ])('says so when the product query returns %s', async (_label, result, text) => {
    await renderLoaded()
    respond('products', result)

    await act(async () => fireEvent.click(screen.getByRole('button', { name: '+ Add item' })))

    expect(screen.getByRole('option', { name: text })).toBeTruthy()
  })

  it('adds the chosen product and quantity, then resets, closes and reloads', async () => {
    await renderLoaded()
    await openAddForm()
    queue('shopping_list', { data: null }, { error: null })

    fireEvent.change(screen.getByLabelText('Product'), { target: { value: 'p2' } })
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '3' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add' })))

    const existing = queriesWith('shopping_list', 'maybeSingle')[0]
    expect(calledWith(existing, 'eq')).toEqual(['product_id', 'p2'])
    expect(calledWith(existing, 'is')).toEqual(['completed_at', null])
    expect(calledWith(queriesWith('shopping_list', 'insert')[0], 'insert')).toEqual([{ user_id: 'user-1', product_id: 'p2', quantity_needed: 3 }])
    expect(screen.queryByLabelText('Product')).toBeNull()
    expect(loads()).toHaveLength(2)
  })

  it.each([
    ['no product', '', '1', 'Please select a product.'],
    ['a zero quantity', 'p1', '0', 'Quantity must be greater than 0.'],
    ['a blank quantity', 'p1', '', 'Quantity must be greater than 0.'],
  ])('rejects %s without querying', async (_label, productId, qty, message) => {
    await renderLoaded()
    await openAddForm()

    fireEvent.change(screen.getByLabelText('Product'), { target: { value: productId } })
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: qty } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add' })))

    expect(screen.getByText(message)).toBeTruthy()
    expect(queriesWith('shopping_list', 'maybeSingle')).toHaveLength(0)
  })

  it('refuses a product that already has an open entry', async () => {
    await renderLoaded()
    await openAddForm()
    queue('shopping_list', { data: { id: 'e1' } })

    fireEvent.change(screen.getByLabelText('Product'), { target: { value: 'p1' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add' })))

    expect(screen.getByText('Already on list.')).toBeTruthy()
    expect(queriesWith('shopping_list', 'insert')).toHaveLength(0)
  })

  it('refuses to add without a signed-in user', async () => {
    await renderLoaded()
    await openAddForm()
    auth.getUser.mockResolvedValue({ data: { user: null } })

    fireEvent.change(screen.getByLabelText('Product'), { target: { value: 'p2' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add' })))

    expect(screen.getByText('Not signed in')).toBeTruthy()
    expect(queriesWith('shopping_list', 'insert')).toHaveLength(0)
  })

  it('shows Adding… while the insert is in flight, then the insert error, keeping the form', async () => {
    await renderLoaded()
    await openAddForm()
    let finish: (value: { error: { message: string } }) => void = () => {}
    queue('shopping_list', { data: null }, new Promise(resolve => { finish = resolve }))

    fireEvent.change(screen.getByLabelText('Product'), { target: { value: 'p1' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add' })))
    expect((screen.getByRole('button', { name: 'Adding…' }) as HTMLButtonElement).disabled).toBe(true)

    await act(async () => finish({ error: { message: 'duplicate key value' } }))

    expect(screen.getByText('duplicate key value')).toBeTruthy()
    expect((screen.getByLabelText('Product') as HTMLSelectElement).value).toBe('p1')
    expect(loads()).toHaveLength(1)
  })
})
