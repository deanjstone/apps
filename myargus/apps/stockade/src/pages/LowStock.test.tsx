import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import LowStock from './LowStock'
import type { Product } from '../lib/types'
import { auth, calledWith, queriesFor, queriesWith, queue, realtime, resetSupabase, respond } from '../test/supabaseFake'

vi.mock('../lib/supabase', async () => (await import('../test/supabaseFake')).supabaseModule)
vi.mock('../lib/realtime', async () => (await import('../test/supabaseFake')).realtimeModule)

// Characterization tests: pin the low-stock page against a faked
// Supabase query builder.

function product(id: string, name: string, overrides: Partial<Product> = {}): Product {
  return {
    id, user_id: 'user-1', name,
    category_id: null, location_id: null, barcode: null, quantity: 0, unit: null,
    min_quantity: null, expiry_date: null, notes: null,
    created_at: '2026-01-01', updated_at: '2026-01-01',
    ...overrides,
  }
}

function daysFromNow(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
}

const MILK = product('p1', 'Milk', { quantity: 0.5, min_quantity: 2, unit: 'L' })
const EGGS = product('p2', 'Eggs', { quantity: 6, min_quantity: 6 })
const RICE = product('p3', 'Rice', { quantity: 5, min_quantity: 1 })
const SALT = product('p4', 'Salt', { quantity: 0 })

function cardFor(name: string) {
  return screen.getByText(name).closest('[data-slot="card-list-item"]') as HTMLElement
}

function listedNames() {
  return Array.from(document.querySelectorAll('[data-slot="card-list-item-title"]')).map(s => s.textContent)
}

async function renderLoaded(products: Product[] = [MILK, EGGS, RICE, SALT], onList: string[] = []) {
  respond('products', { data: products })
  respond('shopping_list', { data: onList.map(id => ({ product_id: id })) })
  render(<LowStock />)
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
}

beforeEach(() => {
  resetSupabase()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('LowStock list', () => {
  it('queries products with a minimum and open list entries', async () => {
    await renderLoaded()

    const productsQuery = queriesFor('products')[0]
    expect(calledWith(productsQuery, 'not')).toEqual(['min_quantity', 'is', null])
    expect(calledWith(productsQuery, 'filter')).toBeUndefined()
    expect(calledWith(productsQuery, 'order')).toEqual(['name'])
    expect(calledWith(queriesFor('shopping_list')[0], 'is')).toEqual(['completed_at', null])
  })

  it('keeps only products at or under their minimum, whatever the server returns', async () => {
    await renderLoaded()

    expect(listedNames()).toEqual(['Milk', 'Eggs'])
    expect(within(cardFor('Milk')).getByText('0.5 / 2 L')).toBeTruthy()
    expect(within(cardFor('Eggs')).getByText('6 / 6')).toBeTruthy()
  })

  it('flags products expiring within 30 days, not later ones', async () => {
    await renderLoaded([
      product('p5', 'Yoghurt', { quantity: 0, min_quantity: 1, expiry_date: daysFromNow(10) }),
      product('p6', 'Honey', { quantity: 0, min_quantity: 1, expiry_date: daysFromNow(90) }),
    ])

    expect(within(cardFor('Yoghurt')).getByText('Expires soon')).toBeTruthy()
    expect(within(cardFor('Honey')).queryByText('Expires soon')).toBeNull()
  })

  it('shows products already on the list as disabled', async () => {
    await renderLoaded([MILK, EGGS], ['p2'])

    const onList = within(cardFor('Eggs')).getByRole('button') as HTMLButtonElement
    expect(onList.textContent).toBe('On list ✓')
    expect(onList.disabled).toBe(true)
    expect((within(cardFor('Milk')).getByRole('button') as HTMLButtonElement).textContent).toBe('Add to list')
  })

  it('shows Loading… first, then the all-stocked state', async () => {
    let finish: (value: { data: Product[] }) => void = () => {}
    respond('products', new Promise(resolve => { finish = resolve }))
    render(<LowStock />)
    expect(screen.getByText('Loading…')).toBeTruthy()

    await act(async () => finish({ data: [RICE] }))

    expect(screen.getByText('No low-stock products')).toBeTruthy()
    expect(screen.getByText("You're all stocked up.")).toBeTruthy()
  })

  it('shows the load error', async () => {
    respond('products', { error: { message: 'JWT expired' } })
    render(<LowStock />)

    expect(await screen.findByText('Failed to load products: JWT expired')).toBeTruthy()
  })

  it('subscribes to products and the shopping list, remounting a card whose list membership changed', async () => {
    await renderLoaded([MILK])
    expect(realtime.tables).toEqual(['products', 'shopping_list'])
    respond('shopping_list', { data: [{ product_id: 'p1' }] })

    await act(async () => realtime.onChange?.())

    expect(within(cardFor('Milk')).getByRole('button').textContent).toBe('On list ✓')
  })
})

describe('LowStock add to list', () => {
  it('adds the shortfall, rounded to cents, and marks the card added', async () => {
    await renderLoaded([product('p7', 'Flour', { quantity: 0.333, min_quantity: 2 })])
    queue('shopping_list', { error: null })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add to list' })))

    expect(calledWith(queriesWith('shopping_list', 'insert')[0], 'insert')).toEqual([{ user_id: 'user-1', product_id: 'p7', quantity_needed: 1.67 }])
    const button = screen.getByRole('button') as HTMLButtonElement
    expect(button.textContent).toBe('Added ✓')
    expect(button.disabled).toBe(true)
  })

  it('asks for at least 1 when the shortfall is smaller', async () => {
    await renderLoaded([EGGS])
    queue('shopping_list', { error: null })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add to list' })))

    expect(calledWith(queriesWith('shopping_list', 'insert')[0], 'insert')).toEqual([{ user_id: 'user-1', product_id: 'p2', quantity_needed: 1 }])
  })

  it('shows Adding… while the insert is in flight', async () => {
    await renderLoaded([MILK])
    let finish: (value: { error: null }) => void = () => {}
    queue('shopping_list', new Promise(resolve => { finish = resolve }))

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add to list' })))
    expect((screen.getByRole('button') as HTMLButtonElement).textContent).toBe('Adding…')

    await act(async () => finish({ error: null }))
    expect(screen.getByRole('button').textContent).toBe('Added ✓')
  })

  it('shows the error and re-enables the button when the insert fails', async () => {
    await renderLoaded([MILK])
    queue('shopping_list', { error: { message: 'duplicate key value' } })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add to list' })))

    expect(within(cardFor('Milk')).getByText('duplicate key value')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Add to list' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('refuses to add without a signed-in user', async () => {
    auth.getUser.mockResolvedValue({ data: { user: null } })
    await renderLoaded([MILK])

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add to list' })))

    expect(within(cardFor('Milk')).getByText('Not signed in')).toBeTruthy()
    expect(queriesWith('shopping_list', 'insert')).toHaveLength(0)
  })
})
