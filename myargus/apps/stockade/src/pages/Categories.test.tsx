import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Categories from './Categories'
import type { Category } from '../lib/types'
import { auth, calledWith, queriesFor, queriesWith, queue, resetSupabase, respond } from '../test/supabaseFake'

vi.mock('../lib/supabase', async () => (await import('../test/supabaseFake')).supabaseModule)

// Characterization tests: pin the categories page against a faked
// Supabase query builder.

function category(id: string, name: string, type: Category['type']): Category {
  return { id, user_id: 'user-1', name, type, created_at: '2026-01-01' }
}

const TOOLS = category('c1', 'Tools', 'item')
const DAIRY = category('c2', 'Dairy', 'product')
const CLEANING = category('c3', 'Cleaning', 'both')

function rowFor(name: string) {
  return screen.getByText(name).closest('[data-slot="card-list-item"]') as HTMLElement
}

async function renderLoaded(categories: Category[] = [TOOLS, DAIRY, CLEANING]) {
  respond('categories', { data: categories })
  render(<Categories />)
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

describe('Categories list', () => {
  it('shows Loading… until the query settles, then each category with its type label', async () => {
    let finish: (value: { data: Category[] }) => void = () => {}
    respond('categories', new Promise(resolve => { finish = resolve }))
    render(<Categories />)
    expect(screen.getByText('Loading…')).toBeTruthy()

    await act(async () => finish({ data: [TOOLS, DAIRY, CLEANING] }))

    expect(screen.queryByText('Loading…')).toBeNull()
    expect(within(rowFor('Tools')).getByText('Items only')).toBeTruthy()
    expect(within(rowFor('Dairy')).getByText('Products only')).toBeTruthy()
    expect(within(rowFor('Cleaning')).getByText('Items & Products')).toBeTruthy()
    expect(calledWith(queriesFor('categories')[0], 'order')).toEqual(['name'])
  })

  it('shows the empty state when there are none', async () => {
    await renderLoaded([])

    expect(screen.getByText('No categories yet. Add your first one.')).toBeTruthy()
  })

  it('shows the load error', async () => {
    respond('categories', { data: null, error: { message: 'permission denied' } })
    render(<Categories />)

    expect(await screen.findByText('permission denied')).toBeTruthy()
    expect(screen.getByText('No categories yet. Add your first one.')).toBeTruthy()
  })

  it('filters by exact type: Both shows only both-type categories', async () => {
    await renderLoaded()

    fireEvent.click(screen.getByRole('button', { name: 'Items' }))
    expect(screen.queryByText('Tools')).toBeTruthy()
    expect(screen.queryByText('Cleaning')).toBeNull()
    expect(screen.getByRole('button', { name: 'Items' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Both' }))
    expect(screen.queryByText('Tools')).toBeNull()
    expect(screen.queryByText('Cleaning')).toBeTruthy()
  })

  it('says so when a filter matches nothing', async () => {
    await renderLoaded([TOOLS])

    fireEvent.click(screen.getByRole('button', { name: 'Products' }))

    expect(screen.getByText('No categories for this filter.')).toBeTruthy()
  })
})

describe('Categories form', () => {
  it('creates a category with a trimmed name, defaulting to both, and appends it', async () => {
    await renderLoaded([TOOLS])
    queue('categories', { data: category('c9', 'Garden', 'both') })

    fireEvent.click(screen.getByRole('button', { name: '+ Add category' }))
    expect(screen.getByRole('heading', { name: 'New category' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText('Name *'))
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: '  Garden  ' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))

    const insert = queriesWith('categories', 'insert')[0]
    expect(calledWith(insert, 'insert')).toEqual([{ user_id: 'user-1', name: 'Garden', type: 'both' }])
    expect(screen.getByText('Garden')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'New category' })).toBeNull()
  })

  it('edits a category in place, prefilled from the row', async () => {
    await renderLoaded([TOOLS, DAIRY])
    queue('categories', { data: { ...TOOLS, name: 'Power tools', type: 'both' } })

    fireEvent.click(within(rowFor('Tools')).getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('heading', { name: 'Edit category' })).toBeTruthy()
    expect((screen.getByLabelText('Name *') as HTMLInputElement).value).toBe('Tools')
    expect((screen.getByLabelText('Applies to *') as HTMLSelectElement).value).toBe('item')
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Power tools' } })
    fireEvent.change(screen.getByLabelText('Applies to *'), { target: { value: 'both' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))

    const update = queriesWith('categories', 'update')[0]
    expect(calledWith(update, 'update')).toEqual([{ name: 'Power tools', type: 'both' }])
    expect(calledWith(update, 'eq')).toEqual(['id', 'c1'])
    expect(within(rowFor('Power tools')).getByText('Items & Products')).toBeTruthy()
    expect(screen.queryByText('Tools')).toBeNull()
  })

  it.each(['insert', 'update'])('keeps the form open and shows the error when the %s fails', async (method) => {
    await renderLoaded([TOOLS])
    queue('categories', { data: null, error: { message: 'duplicate key value' } })

    if (method === 'insert') fireEvent.click(screen.getByRole('button', { name: '+ Add category' }))
    else fireEvent.click(within(rowFor('Tools')).getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Tools' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))

    expect(screen.getByText('duplicate key value')).toBeTruthy()
    expect(screen.getByLabelText('Name *')).toBeTruthy()
  })

  it('refuses to insert without a signed-in user', async () => {
    auth.getUser.mockResolvedValue({ data: { user: null } })
    await renderLoaded([])

    fireEvent.click(screen.getByRole('button', { name: '+ Add category' }))
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Shed' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))

    expect(screen.getByText('Not signed in')).toBeTruthy()
    expect(queriesWith('categories', 'insert')).toHaveLength(0)
  })

  it('cancel closes and resets the form', async () => {
    await renderLoaded([TOOLS])

    fireEvent.click(within(rowFor('Tools')).getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Name *')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '+ Add category' }))
    expect((screen.getByLabelText('Name *') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Applies to *') as HTMLSelectElement).value).toBe('both')
  })
})

describe('Categories delete', () => {
  it('deletes by id after confirming and drops the row', async () => {
    await renderLoaded([TOOLS, DAIRY])

    await act(async () => fireEvent.click(within(rowFor('Tools')).getByRole('button', { name: 'Delete' })))

    expect(window.confirm).toHaveBeenCalledWith('Delete this category?')
    expect(calledWith(queriesWith('categories', 'delete')[0], 'eq')).toEqual(['id', 'c1'])
    expect(screen.queryByText('Tools')).toBeNull()
    expect(screen.getByText('Dairy')).toBeTruthy()
  })

  it('does nothing when the confirm is declined', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    await renderLoaded([TOOLS])

    await act(async () => fireEvent.click(within(rowFor('Tools')).getByRole('button', { name: 'Delete' })))

    expect(queriesWith('categories', 'delete')).toHaveLength(0)
    expect(screen.getByText('Tools')).toBeTruthy()
  })

  it('keeps the row and shows the error when the delete fails', async () => {
    await renderLoaded([TOOLS])
    queue('categories', { error: { message: 'violates foreign key constraint' } })

    await act(async () => fireEvent.click(within(rowFor('Tools')).getByRole('button', { name: 'Delete' })))

    expect(screen.getByText('violates foreign key constraint')).toBeTruthy()
    expect(screen.getByText('Tools')).toBeTruthy()
  })
})
