import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Products from './Products'
import { lookupBarcode } from '../lib/lookup'
import type { Category, Location, Product } from '../lib/types'
import {
  answered, auth, calledWith, queriesFor, queriesWith, queue, realtime, resetSupabase, respond, rpc, storage,
} from '../test/supabaseFake'

vi.mock('../lib/supabase', async () => (await import('../test/supabaseFake')).supabaseModule)
vi.mock('../lib/realtime', async () => (await import('../test/supabaseFake')).realtimeModule)
vi.mock('../lib/lookup', () => ({ lookupBarcode: vi.fn() }))
// The camera scanner stays out of scope; this stand-in reports a fixed code.
vi.mock('../components/BarcodeScanner', () => ({
  default: ({ onScan, onCancel }: { onScan: (code: string) => void; onCancel: () => void }) => (
    <div>
      <button type="button" onClick={() => onScan('9300633603236')}>fake scan</button>
      <button type="button" onClick={onCancel}>fake cancel</button>
    </div>
  ),
}))

// Characterization tests: pin the products page against a faked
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

const PANTRY: Location = { id: 'l1', user_id: 'user-1', name: 'Pantry', parent_id: null, icon: null, created_at: '2026-01-01' }
const DAIRY: Category = { id: 'c1', user_id: 'user-1', name: 'Dairy', type: 'product', created_at: '2026-01-01' }
const TOOLS: Category = { id: 'c2', user_id: 'user-1', name: 'Tools', type: 'item', created_at: '2026-01-01' }

const MILK = product('p1', 'Milk', {
  category_id: 'c1', location_id: 'l1', barcode: '9300633603236', quantity: 1, unit: 'L',
  min_quantity: 2, expiry_date: '2026-10-20', notes: 'Full cream',
})
const RICE = product('p2', 'Rice', { quantity: 5, min_quantity: 1 })
const SALT = product('p3', 'Salt', { quantity: 3 })

function rowFor(name: string) {
  return screen.getByText(name, { selector: '[data-slot="card-list-item-title"]' }).closest('[data-slot="card-list-item"]') as HTMLElement
}

function listedNames() {
  return Array.from(document.querySelectorAll('[data-slot="card-list-item-title"]')).map(p => p.textContent)
}

function field(label: string) {
  return screen.getByLabelText(label) as HTMLInputElement
}

async function save() {
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))
}

async function renderLoaded(products: Product[] = [MILK, RICE, SALT]) {
  respond('products', { data: products })
  render(<Products />)
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
  await waitFor(() => expect(answered).toEqual(expect.arrayContaining(['locations', 'categories'])))
  await act(async () => {})
}

beforeEach(() => {
  resetSupabase()
  respond('locations', { data: [PANTRY] })
  respond('categories', { data: [DAIRY, TOOLS] })
  vi.mocked(lookupBarcode).mockReset()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Products list', () => {
  it('renders each product with its stock badge, lookups and details', async () => {
    await renderLoaded()

    expect(listedNames()).toEqual(['Milk', 'Rice', 'Salt'])
    expect(calledWith(queriesFor('products')[0], 'order')).toEqual(['created_at', { ascending: false }])
    const milk = rowFor('Milk')
    // The second row holds the badge, the quantity and one cut line of the other details.
    const rowText = milk.textContent ?? ''
    for (const text of ['Low stock', 'Dairy', 'Pantry', '1 L', 'Min: 2 L', 'Barcode: 9300633603236', 'Expires: 2026-10-20', 'Full cream']) {
      expect(rowText).toContain(text)
    }
    expect(within(rowFor('Rice')).getByText('OK')).toBeTruthy()
    expect(rowFor('Rice').textContent).toContain('Min: 1')
    expect(within(rowFor('Salt')).queryByText(/Low stock|OK|Min:/)).toBeNull()
  })

  it('counts a product exactly at its minimum as low stock', async () => {
    await renderLoaded([product('p4', 'Eggs', { quantity: 6, min_quantity: 6 })])

    expect(within(rowFor('Eggs')).getByText('Low stock')).toBeTruthy()
  })

  it('shows Loading… first, then the empty state', async () => {
    let finish: (value: { data: Product[] }) => void = () => {}
    respond('products', new Promise(resolve => { finish = resolve }))
    render(<Products />)
    expect(screen.getByText('Loading…')).toBeTruthy()

    await act(async () => finish({ data: [] }))

    expect(screen.getByText('No products yet. Add your first one.')).toBeTruthy()
  })

  it('shows the load error', async () => {
    respond('products', { error: { message: 'JWT expired' } })
    render(<Products />)

    expect(await screen.findByText('JWT expired')).toBeTruthy()
  })

  it('subscribes to products changes and refetches on one', async () => {
    await renderLoaded([SALT])
    expect(realtime.tables).toEqual(['products'])
    respond('products', { data: [RICE, SALT] })

    await act(async () => realtime.onChange?.())

    expect(listedNames()).toEqual(['Rice', 'Salt'])
  })
})

describe('Products form', () => {
  it('creates a product from every field, nulling blanks, and puts it first', async () => {
    await renderLoaded([SALT])
    queue('products', { data: product('p9', 'Butter') })

    fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
    expect(document.activeElement).toBe(field('Name *'))
    expect(field('Quantity *').value).toBe('0')
    expect(Array.from(screen.getByLabelText<HTMLSelectElement>('Category').options).map(o => o.textContent))
      .toEqual(['— none —', 'Dairy'])
    fireEvent.change(field('Name *'), { target: { value: ' Butter ' } })
    fireEvent.change(field('Category'), { target: { value: 'c1' } })
    fireEvent.change(field('Location'), { target: { value: 'l1' } })
    fireEvent.change(field('Barcode'), { target: { value: ' 123 ' } })
    fireEvent.change(field('Quantity *'), { target: { value: '2.5' } })
    fireEvent.change(field('Unit'), { target: { value: ' kg ' } })
    fireEvent.change(field('Min quantity'), { target: { value: '1' } })
    fireEvent.change(field('Expiry date'), { target: { value: '2026-12-01' } })
    fireEvent.change(field('Notes'), { target: { value: ' Salted ' } })
    await save()

    expect(calledWith(queriesWith('products', 'insert')[0], 'insert')).toEqual([{
      user_id: 'user-1', name: 'Butter', category_id: 'c1', location_id: 'l1', barcode: '123', quantity: 2.5,
      unit: 'kg', min_quantity: 1, expiry_date: '2026-12-01', notes: 'Salted',
    }])
    expect(listedNames()).toEqual(['Butter', 'Salt'])
    expect(screen.queryByLabelText('Name *')).toBeNull()
  })

  it('sends nulls for blank optional fields and quantity 0 by default', async () => {
    await renderLoaded([])
    queue('products', { data: product('p9', 'Butter') })

    fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
    fireEvent.change(field('Name *'), { target: { value: 'Butter' } })
    await save()

    expect(calledWith(queriesWith('products', 'insert')[0], 'insert')).toEqual([{
      user_id: 'user-1', name: 'Butter', category_id: null, location_id: null, barcode: null, quantity: 0,
      unit: null, min_quantity: null, expiry_date: null, notes: null,
    }])
  })

  it('edits a product prefilled from the row and replaces it in place', async () => {
    await renderLoaded([MILK, RICE])
    queue('products', { data: { ...MILK, quantity: 4 } })

    fireEvent.click(within(rowFor('Milk')).getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('heading', { name: 'Edit product' })).toBeTruthy()
    expect([
      field('Name *').value, field('Category').value, field('Location').value, field('Barcode').value,
      field('Quantity *').value, field('Unit').value, field('Min quantity').value, field('Expiry date').value,
      field('Notes').value,
    ]).toEqual(['Milk', 'c1', 'l1', '9300633603236', '1', 'L', '2', '2026-10-20', 'Full cream'])
    fireEvent.change(field('Quantity *'), { target: { value: '4' } })
    await save()

    const update = queriesWith('products', 'update')[0]
    expect(calledWith(update, 'update')).toMatchObject([{ name: 'Milk', quantity: 4, min_quantity: 2 }])
    expect(calledWith(update, 'eq')).toEqual(['id', 'p1'])
    expect(within(rowFor('Milk')).getByText('OK')).toBeTruthy()
  })

  it('uploads a chosen photo for the saved product and records it as the primary attachment', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    await renderLoaded([])
    queue('products', { data: product('p9', 'Butter') })
    const photo = new File(['jpeg'], 'butter.jpg', { type: 'image/jpeg' })

    fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
    fireEvent.change(field('Name *'), { target: { value: 'Butter' } })
    fireEvent.change(field('Photo'), { target: { files: [photo] } })
    await save()

    expect(storage.upload).toHaveBeenCalledWith('user-1/products/p9/1700000000000.jpg', photo, { upsert: false })
    expect(rpc).toHaveBeenCalledWith('set_primary_attachment', {
      p_entity_type: 'product', p_entity_id: 'p9', p_storage_path: 'user-1/products/p9/1700000000000.jpg',
    })
    expect(auth.getUser).toHaveBeenCalledTimes(1)
  })

  it('uploads an edited photo under the saved row\'s user id without asking the auth server', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    await renderLoaded([MILK, RICE])
    queue('products', { data: { ...MILK, quantity: 4 } })
    const photo = new File(['jpeg'], 'milk.jpg', { type: 'image/jpeg' })

    fireEvent.click(within(rowFor('Milk')).getByRole('button', { name: 'Edit' }))
    fireEvent.change(field('Photo'), { target: { files: [photo] } })
    await save()

    expect(auth.getUser).not.toHaveBeenCalled()
    expect(storage.upload).toHaveBeenCalledWith('user-1/products/p1/1700000000000.jpg', photo, { upsert: false })
    expect(rpc).toHaveBeenCalledWith('set_primary_attachment', expect.objectContaining({ p_entity_id: 'p1' }))
  })

  describe('when the photo fails after the row saved', () => {
    async function addButterWithPhoto() {
      await renderLoaded([])
      queue('products', { data: product('p9', 'Butter') })
      fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
      fireEvent.change(field('Name *'), { target: { value: 'Butter' } })
      fireEvent.change(field('Photo'), { target: { files: [new File(['jpeg'], 'butter.jpg')] } })
      await save()
    }

    it('keeps the form open with the saved row listed and an inline error', async () => {
      storage.upload.mockResolvedValue({ data: null, error: { message: 'Payload too large' } })

      await addButterWithPhoto()

      expect(screen.getByText("Saved, but the photo didn't upload: Payload too large")).toBeTruthy()
      expect(field('Name *').value).toBe('Butter')
      expect(listedNames()).toEqual(['Butter'])
      expect(rpc).not.toHaveBeenCalled()
    })

    it('retries as an update of the saved row, so nothing is duplicated', async () => {
      storage.upload.mockResolvedValueOnce({ data: null, error: { message: 'Payload too large' } })
      await addButterWithPhoto()
      queue('products', { data: product('p9', 'Butter') })

      await save()

      expect(queriesWith('products', 'insert')).toHaveLength(1)
      const update = queriesWith('products', 'update')[0]
      expect(calledWith(update, 'eq')).toEqual(['id', 'p9'])
      expect(storage.upload).toHaveBeenCalledTimes(2)
      expect(rpc).toHaveBeenLastCalledWith('set_primary_attachment', expect.objectContaining({ p_entity_id: 'p9' }))
      expect(screen.queryByLabelText('Name *')).toBeNull()
      expect(screen.queryByText(/didn't upload/)).toBeNull()
      expect(listedNames()).toEqual(['Butter'])
    })

    it('lets the user close the form and drops the error', async () => {
      storage.upload.mockResolvedValue({ data: null, error: { message: 'Payload too large' } })
      await addButterWithPhoto()

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))

      expect(screen.queryByText(/didn't upload/)).toBeNull()
      expect(listedNames()).toEqual(['Butter'])
    })

    it('refuses to save without a signed-in user, writing nothing', async () => {
      auth.getUser.mockResolvedValue({ data: { user: null } })

      await addButterWithPhoto()

      expect(screen.getByText('Not signed in')).toBeTruthy()
      expect(queriesWith('products', 'insert')).toHaveLength(0)
      expect(storage.upload).not.toHaveBeenCalled()
      expect(field('Name *')).toBeTruthy()
    })

    it('reports a failure to record the attachment', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'row-level security' } })

      await addButterWithPhoto()

      expect(screen.getByText("Saved, but the photo didn't upload: row-level security")).toBeTruthy()
      expect(field('Name *')).toBeTruthy()
    })
  })

  it.each(['insert', 'update'])('keeps the form open and shows the error when the %s fails', async (method) => {
    await renderLoaded([SALT])
    queue('products', { error: { message: 'numeric field overflow' } })

    if (method === 'insert') fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
    else fireEvent.click(within(rowFor('Salt')).getByRole('button', { name: 'Edit' }))
    fireEvent.change(field('Name *'), { target: { value: 'Salt' } })
    await save()

    expect(screen.getByText('numeric field overflow')).toBeTruthy()
    expect(field('Name *')).toBeTruthy()
  })

  it('cancel closes and resets the form', async () => {
    await renderLoaded([MILK])

    fireEvent.click(within(rowFor('Milk')).getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Name *')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
    expect(screen.getByRole('heading', { name: 'New product' })).toBeTruthy()
    expect(field('Name *').value).toBe('')
  })
})

describe('Products barcode scan', () => {
  it('fills the barcode and, when the name is blank, the looked-up name', async () => {
    vi.mocked(lookupBarcode).mockResolvedValue({ name: 'Full Cream Milk', barcode: '9300633603236', unit: '2 L' })
    await renderLoaded([])

    fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
    fireEvent.click(screen.getByTitle('Scan barcode'))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'fake scan' })))

    expect(screen.queryByRole('button', { name: 'fake scan' })).toBeNull()
    expect(lookupBarcode).toHaveBeenCalledWith('9300633603236')
    expect(field('Barcode').value).toBe('9300633603236')
    expect(field('Name *').value).toBe('Full Cream Milk')
    expect(field('Unit').value).toBe('')
  })

  it('keeps a name the user already typed', async () => {
    vi.mocked(lookupBarcode).mockResolvedValue({ name: 'Full Cream Milk', barcode: '9300633603236' })
    await renderLoaded([])

    fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
    fireEvent.change(field('Name *'), { target: { value: 'Milk' } })
    fireEvent.click(screen.getByTitle('Scan barcode'))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'fake scan' })))

    expect(field('Name *').value).toBe('Milk')
    expect(field('Barcode').value).toBe('9300633603236')
  })

  it('keeps the barcode when the lookup finds nothing', async () => {
    vi.mocked(lookupBarcode).mockResolvedValue(null)
    await renderLoaded([])

    fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
    fireEvent.click(screen.getByTitle('Scan barcode'))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'fake scan' })))

    expect(field('Barcode').value).toBe('9300633603236')
    expect(field('Name *').value).toBe('')
  })

  it('closes the scanner on cancel without changing the form', async () => {
    await renderLoaded([])

    fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
    fireEvent.click(screen.getByTitle('Scan barcode'))
    fireEvent.click(screen.getByRole('button', { name: 'fake cancel' }))

    expect(screen.queryByRole('button', { name: 'fake scan' })).toBeNull()
    expect(lookupBarcode).not.toHaveBeenCalled()
    expect(field('Barcode').value).toBe('')
  })
})

describe('Products delete', () => {
  it('deletes by id after confirming and drops the row', async () => {
    await renderLoaded()

    await act(async () => fireEvent.click(within(rowFor('Rice')).getByRole('button', { name: 'Delete' })))

    expect(window.confirm).toHaveBeenCalledWith('Delete this product?')
    expect(calledWith(queriesWith('products', 'delete')[0], 'eq')).toEqual(['id', 'p2'])
    expect(listedNames()).toEqual(['Milk', 'Salt'])
  })

  it('does nothing when the confirm is declined', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    await renderLoaded()

    await act(async () => fireEvent.click(within(rowFor('Rice')).getByRole('button', { name: 'Delete' })))

    expect(queriesWith('products', 'delete')).toHaveLength(0)
  })

  it('keeps the row and shows the error when the delete fails', async () => {
    await renderLoaded()
    queue('products', { error: { message: 'violates foreign key constraint' } })

    await act(async () => fireEvent.click(within(rowFor('Rice')).getByRole('button', { name: 'Delete' })))

    expect(screen.getByText('violates foreign key constraint')).toBeTruthy()
    expect(listedNames()).toEqual(['Milk', 'Rice', 'Salt'])
  })
})
