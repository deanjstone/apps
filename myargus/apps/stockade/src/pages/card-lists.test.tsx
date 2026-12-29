import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import Categories from './Categories'
import Items from './Items'
import Locations from './Locations'
import LowStock from './LowStock'
import Products from './Products'
import Shopping from './Shopping'
import type { Category, Item, Location, Product } from '../lib/types'
import { answered, calledWith, resetSupabase, respond } from '../test/supabaseFake'

vi.mock('../lib/supabase', async () => (await import('../test/supabaseFake')).supabaseModule)
vi.mock('../lib/realtime', async () => (await import('../test/supabaseFake')).realtimeModule)

// issue (map issue): every list page draws its rows with the frontend card-list
// block: a group heading with its count, then two-row cards (title; then status, detail, figure,
// actions). The page tests above pin behaviour; these pin the shape.

const GARAGE: Location = { id: 'l1', user_id: 'user-1', name: 'Garage', parent_id: null, icon: null, created_at: '2026-01-01' }
const SHED: Location = { id: 'l2', user_id: 'user-1', name: 'Shed', parent_id: 'l1', icon: '🏚', created_at: '2026-01-01' }
const TOOLS: Category = { id: 'c1', user_id: 'user-1', name: 'Tools', type: 'item', created_at: '2026-01-01' }
const DAIRY: Category = { id: 'c2', user_id: 'user-1', name: 'Dairy', type: 'product', created_at: '2026-01-01' }

const DRILL: Item = {
  id: 'i1', user_id: 'user-1', name: 'Drill', category_id: 'c1', location_id: 'l1', serial_number: 'SN-42',
  purchase_date: '2025-03-01', purchase_price: 129.5, warranty_date: '2027-03-01', notes: 'Cordless',
  created_at: '2026-01-01', updated_at: '2026-01-01',
}
const LADDER: Item = { ...DRILL, id: 'i2', name: 'Ladder', category_id: null, location_id: null, serial_number: null, purchase_date: null, purchase_price: null, warranty_date: null, notes: null }

function product(id: string, name: string, overrides: Partial<Product> = {}): Product {
  return {
    id, user_id: 'user-1', name, category_id: null, location_id: null, barcode: null, quantity: 0, unit: null,
    min_quantity: null, expiry_date: null, notes: null, created_at: '2026-01-01', updated_at: '2026-01-01', ...overrides,
  }
}
const MILK = product('p1', 'Milk', { category_id: 'c2', location_id: 'l1', quantity: 1, unit: 'L', min_quantity: 2, barcode: '930' })
const RICE = product('p2', 'Rice', { quantity: 5, min_quantity: 1 })

const cards = () => Array.from(document.querySelectorAll<HTMLElement>('[data-slot="card-list-item"]'))
const slot = (card: HTMLElement, name: string) => card.querySelector<HTMLElement>(`[data-slot="card-list-item-${name}"]`)
const rows = (card: HTMLElement) => card.querySelectorAll('[data-slot="card-list-item-row"]').length
const cardFor = (title: string) => {
  const found = cards().find((card) => slot(card, 'title')?.textContent === title)
  if (!found) throw new Error(`no card titled ${title}`)
  return found
}
const groupNamed = (name: string) => {
  const heading = screen.getByRole('heading', { name: new RegExp(`^${name}\\s*\\d+$`) })
  return heading.closest('[data-slot="card-list-group"]') as HTMLElement
}
const countOf = (group: HTMLElement) => group.querySelector('[data-slot="card-list-group-count"]')?.textContent

beforeEach(() => {
  resetSupabase()
  respond('locations', { data: [GARAGE, SHED] })
  respond('categories', { data: [TOOLS, DAIRY] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Items cards', () => {
  it('groups the items under a counted heading, one two-row card each', async () => {
    respond('items', { data: [DRILL, LADDER] })
    render(<Items />)
    await waitFor(() => expect(answered).toEqual(expect.arrayContaining(['items', 'locations', 'categories'])))
    await screen.findByText('Drill')

    expect(countOf(groupNamed('Items'))).toBe('2')
    const drill = cardFor('Drill')
    expect(rows(drill)).toBe(2)
    expect(slot(drill, 'status')?.textContent).toBe('Tools')
    for (const text of ['Garage', 'S/N: SN-42', 'Bought: 2025-03-01', 'Warranty: 2027-03-01', 'Cordless']) {
      expect(slot(drill, 'branch')?.textContent).toContain(text)
    }
    expect(slot(drill, 'check')?.textContent).toBe('$129.50')
    expect(within(slot(drill, 'time')!).getByRole('button', { name: 'Edit' })).toBeTruthy()
    expect(within(slot(drill, 'time')!).getByRole('button', { name: 'Delete' })).toBeTruthy()
    expect(slot(cardFor('Ladder'), 'status')).toBeNull()
  })
})

describe('Products cards', () => {
  it('shows the stock badge, quantity and details on the second row', async () => {
    respond('products', { data: [MILK, RICE] })
    render(<Products />)
    await screen.findByText('Milk')
    await waitFor(() => expect(answered).toEqual(expect.arrayContaining(['locations', 'categories'])))

    expect(countOf(groupNamed('Products'))).toBe('2')
    const milk = cardFor('Milk')
    expect(rows(milk)).toBe(2)
    expect(slot(milk, 'status')?.textContent).toBe('Low stock')
    expect(slot(milk, 'check')?.textContent).toBe('1 L')
    for (const text of ['Dairy', 'Garage', 'Min: 2 L', 'Barcode: 930']) {
      expect(slot(milk, 'branch')?.textContent).toContain(text)
    }
    expect(within(slot(milk, 'time')!).getByRole('button', { name: 'Delete' })).toBeTruthy()
    expect(slot(cardFor('Rice'), 'status')?.textContent).toBe('OK')
  })
})

describe('Categories cards', () => {
  it('counts the categories the filter shows and puts the type on the second row', async () => {
    respond('categories', { data: [TOOLS, DAIRY] })
    render(<Categories />)
    await screen.findByText('Tools')

    expect(countOf(groupNamed('Categories'))).toBe('2')
    expect(slot(cardFor('Tools'), 'status')?.textContent).toBe('Items only')
    expect(within(slot(cardFor('Dairy'), 'time')!).getByRole('button', { name: 'Edit' })).toBeTruthy()
  })
})

describe('Locations cards', () => {
  it('keeps the tree indent and names the parent', async () => {
    respond('locations', { data: [GARAGE, SHED] })
    render(<Locations />)
    await screen.findByText('Shed')

    expect(countOf(groupNamed('Locations'))).toBe('2')
    expect(cardFor('Garage').style.marginLeft).toBe('0rem')
    expect(cardFor('Shed').style.marginLeft).toBe('1.5rem')
    expect(slot(cardFor('Shed'), 'status')?.textContent).toBe('🏚')
    expect(slot(cardFor('Shed'), 'branch')?.textContent).toBe('Garage')
    expect(slot(cardFor('Garage'), 'status')?.textContent).toBe('📍')
  })
})

describe('Low stock cards', () => {
  it('shows the shortfall and the add button on the second row', async () => {
    respond('products', { data: [MILK] })
    respond('shopping_list', { data: [] })
    render(<LowStock />)
    await screen.findByText('Milk')

    expect(countOf(groupNamed('Low stock'))).toBe('1')
    const milk = cardFor('Milk')
    expect(rows(milk)).toBe(2)
    expect(slot(milk, 'check')?.textContent).toBe('1 / 2 L')
    expect(within(slot(milk, 'time')!).getByRole('button', { name: 'Add to list' })).toBeTruthy()
  })
})

describe('Shopping cards', () => {
  const entry = (id: string, name: string, completedAt: string | null) => ({
    id, user_id: 'user-1', product_id: `p-${id}`, quantity_needed: 2, completed_at: completedAt, created_at: '2026-01-01',
    products: { name, unit: 'L', barcode: null },
  })

  it('splits To buy from Completed, each with its count and cards that keep every control', async () => {
    const entries = [entry('e1', 'Milk', null), entry('e2', 'Bread', null), entry('e3', 'Eggs', '2026-10-10T00:00:00Z')]
    respond('shopping_list', (query) => (calledWith(query, 'order') ? { data: entries } : { data: null, error: null }))
    render(<Shopping />)
    await screen.findByText('Milk')

    expect(countOf(groupNamed('To buy'))).toBe('2')
    expect(countOf(groupNamed('Completed'))).toBe('1')
    const milk = cardFor('Milk')
    expect(rows(milk)).toBe(2)
    expect(within(slot(milk, 'status')!).getByRole('checkbox', { name: 'Mark Milk complete' })).toBeTruthy()
    expect((within(slot(milk, 'check')!).getByLabelText('Quantity for Milk') as HTMLInputElement).value).toBe('2')
    expect(within(slot(milk, 'time')!).getByRole('button', { name: 'Remove Milk' })).toBeTruthy()
    const eggs = cardFor('Eggs')
    expect(within(slot(eggs, 'status')!).getByRole('checkbox', { name: 'Mark Eggs pending' })).toBeTruthy()
    expect(slot(eggs, 'check')?.textContent).toContain('2')
    expect(screen.getByRole('button', { name: 'Clear completed' })).toBeTruthy()
  })
})
