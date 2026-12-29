import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Items from './Items'
import type { Category, Item, Location } from '../lib/types'
import {
  answered, auth, calledWith, queriesFor, queriesWith, queue, realtime, resetSupabase, respond, rpc, storage,
} from '../test/supabaseFake'

vi.mock('../lib/supabase', async () => (await import('../test/supabaseFake')).supabaseModule)
vi.mock('../lib/realtime', async () => (await import('../test/supabaseFake')).realtimeModule)

// Characterization tests: pin the items page against a faked Supabase
// query builder. Photos go through the real shared.ts helpers into the fake.

function item(id: string, name: string, overrides: Partial<Item> = {}): Item {
  return {
    id, user_id: 'user-1', name,
    category_id: null, location_id: null, serial_number: null, purchase_date: null,
    purchase_price: null, warranty_date: null, notes: null,
    created_at: '2026-01-01', updated_at: '2026-01-01',
    ...overrides,
  }
}

const GARAGE: Location = { id: 'l1', user_id: 'user-1', name: 'Garage', parent_id: null, icon: null, created_at: '2026-01-01' }
const TOOLS: Category = { id: 'c1', user_id: 'user-1', name: 'Tools', type: 'item', created_at: '2026-01-01' }
const DAIRY: Category = { id: 'c2', user_id: 'user-1', name: 'Dairy', type: 'product', created_at: '2026-01-01' }

const DRILL = item('i1', 'Drill', {
  category_id: 'c1', location_id: 'l1', serial_number: 'SN-42', purchase_date: '2025-03-01',
  purchase_price: 129.5, warranty_date: '2027-03-01', notes: 'Cordless',
})
const LADDER = item('i2', 'Ladder')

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

async function renderLoaded(items: Item[] = [DRILL, LADDER]) {
  respond('items', { data: items })
  render(<Items />)
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
  await waitFor(() => expect(answered).toEqual(expect.arrayContaining(['locations', 'categories'])))
  await act(async () => {})
}

beforeEach(() => {
  resetSupabase()
  respond('locations', { data: [GARAGE] })
  respond('categories', { data: [TOOLS, DAIRY] })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Items list', () => {
  it('renders each item with its category, location and details, newest first', async () => {
    await renderLoaded()

    expect(listedNames()).toEqual(['Drill', 'Ladder'])
    expect(calledWith(queriesFor('items')[0], 'order')).toEqual(['created_at', { ascending: false }])
    // The second row holds the category, the price and one cut line of the other details.
    const drillText = rowFor('Drill').textContent ?? ''
    for (const text of ['Tools', 'Garage', 'S/N: SN-42', 'Bought: 2025-03-01', '$129.50', 'Warranty: 2027-03-01', 'Cordless']) {
      expect(drillText).toContain(text)
    }
    expect(within(rowFor('Ladder')).queryByText(/S\/N|Bought|Warranty|\$/)).toBeNull()
  })

  it('shows a $0.00 price rather than hiding a zero', async () => {
    await renderLoaded([item('i3', 'Freebie', { purchase_price: 0 })])

    expect(within(rowFor('Freebie')).getByText('$0.00')).toBeTruthy()
  })

  it('shows the primary photo when one exists', async () => {
    respond('attachments', { data: [{ entity_id: 'i1', storage_path: 'user-1/items/i1/1.jpg' }] })
    await renderLoaded([DRILL])

    expect((await screen.findByRole('img', { name: 'Drill' })).getAttribute('src')).toBe('https://cdn.test/photo.jpg')
  })

  it('shows Loading… first, then the empty state', async () => {
    let finish: (value: { data: Item[] }) => void = () => {}
    respond('items', new Promise(resolve => { finish = resolve }))
    render(<Items />)
    expect(screen.getByText('Loading…')).toBeTruthy()

    await act(async () => finish({ data: [] }))

    expect(screen.getByText('No items yet. Add your first one.')).toBeTruthy()
  })

  it('shows the load error', async () => {
    respond('items', { error: { message: 'JWT expired' } })
    render(<Items />)

    expect(await screen.findByText('JWT expired')).toBeTruthy()
  })

  it('subscribes to items changes and refetches on one', async () => {
    await renderLoaded([LADDER])
    expect(realtime.tables).toEqual(['items'])
    respond('items', { data: [DRILL, LADDER] })

    await act(async () => realtime.onChange?.())

    expect(queriesFor('items')).toHaveLength(2)
    expect(listedNames()).toEqual(['Drill', 'Ladder'])
  })
})

describe('Items form', () => {
  it('creates an item from every field, nulling blanks, and puts it first', async () => {
    await renderLoaded([LADDER])
    queue('items', { data: item('i9', 'Saw') })

    fireEvent.click(screen.getByRole('button', { name: '+ Add item' }))
    expect(document.activeElement).toBe(field('Name *'))
    expect(Array.from(screen.getByLabelText<HTMLSelectElement>('Category').options).map(o => o.textContent))
      .toEqual(['— none —', 'Tools'])
    fireEvent.change(field('Name *'), { target: { value: ' Saw ' } })
    fireEvent.change(field('Category'), { target: { value: 'c1' } })
    fireEvent.change(field('Location'), { target: { value: 'l1' } })
    fireEvent.change(field('Serial number'), { target: { value: ' SN-1 ' } })
    fireEvent.change(field('Purchase date'), { target: { value: '2026-02-01' } })
    fireEvent.change(field('Purchase price'), { target: { value: '19.99' } })
    fireEvent.change(field('Warranty expires'), { target: { value: '2028-02-01' } })
    fireEvent.change(field('Notes'), { target: { value: ' Hand saw ' } })
    await save()

    expect(calledWith(queriesWith('items', 'insert')[0], 'insert')).toEqual([{
      user_id: 'user-1', name: 'Saw', category_id: 'c1', location_id: 'l1', serial_number: 'SN-1',
      purchase_date: '2026-02-01', purchase_price: 19.99, warranty_date: '2028-02-01', notes: 'Hand saw',
    }])
    expect(listedNames()).toEqual(['Saw', 'Ladder'])
    expect(screen.queryByLabelText('Name *')).toBeNull()
  })

  it('sends nulls for every blank optional field', async () => {
    await renderLoaded([])
    queue('items', { data: item('i9', 'Saw') })

    fireEvent.click(screen.getByRole('button', { name: '+ Add item' }))
    fireEvent.change(field('Name *'), { target: { value: 'Saw' } })
    await save()

    expect(calledWith(queriesWith('items', 'insert')[0], 'insert')).toEqual([{
      user_id: 'user-1', name: 'Saw', category_id: null, location_id: null, serial_number: null,
      purchase_date: null, purchase_price: null, warranty_date: null, notes: null,
    }])
    expect(storage.upload).not.toHaveBeenCalled()
  })

  it('edits an item prefilled from the row and replaces it in place', async () => {
    await renderLoaded([DRILL, LADDER])
    queue('items', { data: { ...DRILL, name: 'Hammer drill' } })

    fireEvent.click(within(rowFor('Drill')).getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('heading', { name: 'Edit item' })).toBeTruthy()
    expect([
      field('Name *').value, field('Category').value, field('Location').value, field('Serial number').value,
      field('Purchase date').value, field('Purchase price').value, field('Warranty expires').value, field('Notes').value,
    ]).toEqual(['Drill', 'c1', 'l1', 'SN-42', '2025-03-01', '129.5', '2027-03-01', 'Cordless'])
    fireEvent.change(field('Name *'), { target: { value: 'Hammer drill' } })
    await save()

    const update = queriesWith('items', 'update')[0]
    expect(calledWith(update, 'update')).toMatchObject([{ name: 'Hammer drill', purchase_price: 129.5 }])
    expect(calledWith(update, 'eq')).toEqual(['id', 'i1'])
    expect(listedNames()).toEqual(['Hammer drill', 'Ladder'])
  })

  it('uploads a chosen photo for the saved item and records it as the primary attachment', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    await renderLoaded([])
    queue('items', { data: item('i9', 'Saw') })
    const photo = new File(['jpeg'], 'saw.png', { type: 'image/png' })

    fireEvent.click(screen.getByRole('button', { name: '+ Add item' }))
    fireEvent.change(field('Name *'), { target: { value: 'Saw' } })
    fireEvent.change(field('Photo'), { target: { files: [photo] } })
    await save()

    expect(storage.upload).toHaveBeenCalledWith('user-1/items/i9/1700000000000.png', photo, { upsert: false })
    expect(rpc).toHaveBeenCalledWith('set_primary_attachment', {
      p_entity_type: 'item', p_entity_id: 'i9', p_storage_path: 'user-1/items/i9/1700000000000.png',
    })
    expect(auth.getUser).toHaveBeenCalledTimes(1)
    expect(screen.queryByLabelText('Name *')).toBeNull()
  })

  it('uploads an edited photo under the saved row\'s user id without asking the auth server', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    await renderLoaded([DRILL])
    queue('items', { data: { ...DRILL, name: 'Hammer drill' } })
    const photo = new File(['jpeg'], 'drill.jpg', { type: 'image/jpeg' })

    fireEvent.click(within(rowFor('Drill')).getByRole('button', { name: 'Edit' }))
    fireEvent.change(field('Photo'), { target: { files: [photo] } })
    await save()

    expect(auth.getUser).not.toHaveBeenCalled()
    expect(storage.upload).toHaveBeenCalledWith('user-1/items/i1/1700000000000.jpg', photo, { upsert: false })
    expect(rpc).toHaveBeenCalledWith('set_primary_attachment', expect.objectContaining({ p_entity_id: 'i1' }))
  })

  describe('when the photo fails after the row saved', () => {
    async function addSawWithPhoto() {
      await renderLoaded([])
      queue('items', { data: item('i9', 'Saw') })
      fireEvent.click(screen.getByRole('button', { name: '+ Add item' }))
      fireEvent.change(field('Name *'), { target: { value: 'Saw' } })
      fireEvent.change(field('Photo'), { target: { files: [new File(['jpeg'], 'saw.jpg')] } })
      await save()
    }

    it('keeps the form open with the saved row listed and an inline error', async () => {
      storage.upload.mockResolvedValue({ data: null, error: { message: 'Payload too large' } })

      await addSawWithPhoto()

      expect(screen.getByText("Saved, but the photo didn't upload: Payload too large")).toBeTruthy()
      expect(field('Name *').value).toBe('Saw')
      expect(listedNames()).toEqual(['Saw'])
      expect(rpc).not.toHaveBeenCalled()
    })

    it('retries as an update of the saved row, so nothing is duplicated', async () => {
      storage.upload.mockResolvedValueOnce({ data: null, error: { message: 'Payload too large' } })
      await addSawWithPhoto()
      queue('items', { data: item('i9', 'Saw') })

      await save()

      expect(queriesWith('items', 'insert')).toHaveLength(1)
      const update = queriesWith('items', 'update')[0]
      expect(calledWith(update, 'eq')).toEqual(['id', 'i9'])
      expect(storage.upload).toHaveBeenCalledTimes(2)
      expect(rpc).toHaveBeenLastCalledWith('set_primary_attachment', expect.objectContaining({ p_entity_id: 'i9' }))
      expect(screen.queryByLabelText('Name *')).toBeNull()
      expect(screen.queryByText(/didn't upload/)).toBeNull()
      expect(listedNames()).toEqual(['Saw'])
    })

    it('lets the user close the form and drops the error', async () => {
      storage.upload.mockResolvedValue({ data: null, error: { message: 'Payload too large' } })
      await addSawWithPhoto()

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      fireEvent.click(screen.getByRole('button', { name: '+ Add item' }))

      expect(screen.queryByText(/didn't upload/)).toBeNull()
      expect(listedNames()).toEqual(['Saw'])
    })

    it('refuses to save without a signed-in user, writing nothing', async () => {
      auth.getUser.mockResolvedValue({ data: { user: null } })

      await addSawWithPhoto()

      expect(screen.getByText('Not signed in')).toBeTruthy()
      expect(queriesWith('items', 'insert')).toHaveLength(0)
      expect(storage.upload).not.toHaveBeenCalled()
      expect(field('Name *')).toBeTruthy()
    })

    it('reports a failure to record the attachment', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'row-level security' } })

      await addSawWithPhoto()

      expect(screen.getByText("Saved, but the photo didn't upload: row-level security")).toBeTruthy()
      expect(field('Name *')).toBeTruthy()
    })
  })

  it.each(['insert', 'update'])('keeps the form open and shows the error when the %s fails', async (method) => {
    await renderLoaded([LADDER])
    queue('items', { error: { message: 'value too long for type' } })

    if (method === 'insert') fireEvent.click(screen.getByRole('button', { name: '+ Add item' }))
    else fireEvent.click(within(rowFor('Ladder')).getByRole('button', { name: 'Edit' }))
    fireEvent.change(field('Name *'), { target: { value: 'Saw' } })
    fireEvent.change(field('Photo'), { target: { files: [new File(['jpeg'], 'saw.jpg')] } })
    await save()

    expect(screen.getByText('value too long for type')).toBeTruthy()
    expect(field('Name *')).toBeTruthy()
    expect(storage.upload).not.toHaveBeenCalled()
  })

  it('cancel closes and resets the form', async () => {
    await renderLoaded([DRILL])

    fireEvent.click(within(rowFor('Drill')).getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Name *')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '+ Add item' }))
    expect(screen.getByRole('heading', { name: 'New item' })).toBeTruthy()
    expect(field('Name *').value).toBe('')
  })
})

describe('Items delete', () => {
  it('deletes by id after confirming and drops the row', async () => {
    await renderLoaded()

    await act(async () => fireEvent.click(within(rowFor('Drill')).getByRole('button', { name: 'Delete' })))

    expect(window.confirm).toHaveBeenCalledWith('Delete this item?')
    expect(calledWith(queriesWith('items', 'delete')[0], 'eq')).toEqual(['id', 'i1'])
    expect(listedNames()).toEqual(['Ladder'])
  })

  it('does nothing when the confirm is declined', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    await renderLoaded()

    await act(async () => fireEvent.click(within(rowFor('Drill')).getByRole('button', { name: 'Delete' })))

    expect(queriesWith('items', 'delete')).toHaveLength(0)
  })

  it('keeps the row and shows the error when the delete fails', async () => {
    await renderLoaded()
    queue('items', { error: { message: 'permission denied' } })

    await act(async () => fireEvent.click(within(rowFor('Drill')).getByRole('button', { name: 'Delete' })))

    expect(screen.getByText('permission denied')).toBeTruthy()
    expect(listedNames()).toEqual(['Drill', 'Ladder'])
  })
})
