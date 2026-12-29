import { useCallback, useEffect, useRef, useState } from 'react'
import { ShoppingCartIcon } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { currentUserId } from '../lib/shared'
import { useRealtimeRefresh } from '../lib/realtime'
import type { ShoppingListEntry, Product } from '../lib/types'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PageHeader } from '@/components/page-header'
import { EmptyPage } from '@/components/empty-page'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'

interface ShoppingEntry extends ShoppingListEntry {
  products: { name: string; unit: string | null; barcode: string | null }
}

type ProductOption = Pick<Product, 'id' | 'name' | 'unit'>

// Registry Checkbox, keeping the list's keyboard contract: Enter toggles as well as Space.
function RemoveButton({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <Button
      type="button"
      onClick={onRemove}
      aria-label={`Remove ${name}`}
      variant="ghost"
      size="icon-sm"
      className="shrink-0 text-lg leading-none text-muted-foreground hover:text-destructive"
    >
      ×
    </Button>
  )
}

function EntryCheckbox({ checked, label, onToggle }: { checked: boolean; label: string; onToggle: () => void }) {
  return (
    <Checkbox
      checked={checked}
      aria-label={label}
      onCheckedChange={() => onToggle()}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onToggle()
        }
      }}
      onKeyUp={e => {
        // Space is handled on keydown above; skip Base UI's own keyup toggle so it fires once.
        if (e.key === ' ') e.preventBaseUIHandler()
      }}
      className="size-5 rounded-md"
    />
  )
}

export default function Shopping() {
  const [entries, setEntries] = useState<ShoppingEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [addOpen, setAddOpen] = useState(false)
  const [productOptions, setProductOptions] = useState<ProductOption[] | 'loading' | 'error'>('loading')
  const [selectedProduct, setSelectedProduct] = useState('')
  const [qty, setQty] = useState('1')
  const [addError, setAddError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  // Debounce handles for the per-row quantity inputs. A module-level Map
  // previously held these, so a timer could fire after the page was gone and
  // write to a row the user had navigated away from.
  const debounceTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const timers = debounceTimers.current
    return () => {
      timers.forEach(clearTimeout)
      timers.clear()
    }
  }, [])

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('shopping_list')
      .select('*, products(name, unit, barcode)')
      .order('created_at', { ascending: true })

    if (error) {
      setLoadError(error.message)
      setLoading(false)
      return
    }
    setLoadError(null)
    setEntries((data ?? []) as ShoppingEntry[])
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // products too: entries render the joined product name and unit.
  useRealtimeRefresh(['shopping_list', 'products'], () => void load())

  const pending = entries.filter(e => e.completed_at === null)
  const completed = entries.filter(e => e.completed_at !== null)

  async function toggleEntry(entry: ShoppingEntry) {
    const { error } = await supabase
      .from('shopping_list')
      .update({ completed_at: entry.completed_at === null ? new Date().toISOString() : null })
      .eq('id', entry.id)
    if (error) {
      console.error('Failed to update entry:', error.message)
      return
    }
    void load()
  }

  function changeQuantity(entryId: string, value: string) {
    setEntries(prev =>
      prev.map(e => (e.id === entryId ? { ...e, quantity_needed: Number(value) } : e)),
    )

    const timers = debounceTimers.current
    const existing = timers.get(entryId)
    if (existing) clearTimeout(existing)
    timers.set(
      entryId,
      setTimeout(async () => {
        timers.delete(entryId)
        const parsed = parseFloat(value)
        if (isNaN(parsed) || parsed <= 0) return
        const { error } = await supabase
          .from('shopping_list')
          .update({ quantity_needed: parsed })
          .eq('id', entryId)
        if (error) console.error('Failed to update quantity:', error.message)
      }, 600),
    )
  }

  async function deleteEntry(entryId: string) {
    const { error } = await supabase.from('shopping_list').delete().eq('id', entryId)
    if (error) {
      console.error('Failed to delete entry:', error.message)
      return
    }
    void load()
  }

  async function clearCompleted() {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return

    const { error } = await supabase
      .from('shopping_list')
      .delete()
      .eq('user_id', user.id)
      .not('completed_at', 'is', null)
    if (error) {
      console.error('Failed to clear completed:', error.message)
      return
    }
    void load()
  }

  async function toggleAddForm() {
    if (addOpen) {
      setAddOpen(false)
      return
    }
    setAddOpen(true)
    setProductOptions('loading')
    const { data, error } = await supabase.from('products').select('id, name, unit').order('name')
    setProductOptions(error || !data ? 'error' : (data as ProductOption[]))
  }

  async function handleAdd() {
    setAddError(null)
    const productId = selectedProduct.trim()
    const quantity = parseFloat(qty)

    if (!productId) {
      setAddError('Please select a product.')
      return
    }
    if (isNaN(quantity) || quantity <= 0) {
      setAddError('Quantity must be greater than 0.')
      return
    }

    const { data: existing } = await supabase
      .from('shopping_list')
      .select('id')
      .eq('product_id', productId)
      .is('completed_at', null)
      .maybeSingle()

    if (existing) {
      setAddError('Already on list.')
      return
    }

    const userId = await currentUserId()
    if (!userId) {
      setAddError('Not signed in')
      return
    }

    setAdding(true)
    const { error } = await supabase
      .from('shopping_list')
      .insert({ user_id: userId, product_id: productId, quantity_needed: quantity })
    setAdding(false)

    if (error) {
      setAddError(error.message)
      return
    }

    setSelectedProduct('')
    setQty('1')
    setAddOpen(false)
    void load()
  }

  return (
    <div>
      <PageHeader
        className="mb-6"
        title={
          <span className="flex items-center gap-2">
            Shopping List
            <Badge variant="secondary">{pending.length}</Badge>
          </span>
        }
        actions={
          <Button type="button" onClick={toggleAddForm}>
            {addOpen ? '✕ Cancel' : '+ Add item'}
          </Button>
        }
      />

      {addOpen && (
        <div className="mb-6 bg-card border border-border rounded-xl p-4">
          <p className="text-sm font-medium text-muted-foreground mb-3">Add to shopping list</p>
          <div className="flex items-end gap-3 flex-wrap">
            <div className="flex-1 min-w-40">
              <Label className="block text-2xs text-muted-foreground mb-1" htmlFor="shopping-product-select">
                Product
              </Label>
              <select
                id="shopping-product-select"
                value={selectedProduct}
                onChange={e => setSelectedProduct(e.target.value)}
                className="w-full border border-input bg-muted rounded-lg px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-ring"
              >
                {productOptions === 'loading' ? (
                  <option value="">Loading products…</option>
                ) : productOptions === 'error' ? (
                  <option value="">Failed to load products</option>
                ) : productOptions.length === 0 ? (
                  <option value="">No products found</option>
                ) : (
                  <>
                    <option value="">Select a product…</option>
                    {productOptions.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.unit ? `${p.name} (${p.unit})` : p.name}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>
            <div className="w-28">
              <Label className="block text-2xs text-muted-foreground mb-1" htmlFor="shopping-qty-input">
                Quantity
              </Label>
              <Input
                id="shopping-qty-input"
                type="number"
                step="0.01"
                min="0.01"
                value={qty}
                onChange={e => setQty(e.target.value)}
              />
            </div>
            <Button
              type="button"
              onClick={handleAdd}
              disabled={adding}
             
            >
              {adding ? 'Adding…' : 'Add'}
            </Button>
          </div>
          {addError && <p className="text-2xs text-destructive mt-2">{addError}</p>}
        </div>
      )}

      {loading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : loadError ? (
        <p className="text-destructive">Failed to load shopping list: {loadError}</p>
      ) : entries.length === 0 ? (
        <EmptyPage
          icon={<ShoppingCartIcon />}
          title="Your shopping list is empty"
          description="Low stock products can be added from the Low Stock page."
        />
      ) : (
        <>
          <CardList>
            <CardListGroup heading="To buy" count={pending.length} empty="No pending items.">
              {pending.map(entry => (
                <CardListItem
                  key={entry.id}
                  title={entry.products.name}
                  status={
                    <EntryCheckbox
                      checked={false}
                      label={`Mark ${entry.products.name} complete`}
                      onToggle={() => toggleEntry(entry)}
                    />
                  }
                  check={
                    <span className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={entry.quantity_needed}
                        onChange={e => changeQuantity(entry.id, e.target.value)}
                        aria-label={`Quantity for ${entry.products.name}`}
                        className="h-7 w-20 px-2 text-right"
                      />
                      {entry.products.unit && <span>{entry.products.unit}</span>}
                    </span>
                  }
                  time={<RemoveButton name={entry.products.name} onRemove={() => deleteEntry(entry.id)} />}
                />
              ))}
            </CardListGroup>

            {completed.length > 0 && (
              <>
                <div className="flex justify-end">
                  <Button type="button" variant="destructive" size="xs" onClick={clearCompleted}>
                    Clear completed
                  </Button>
                </div>
                <CardListGroup heading="Completed" count={completed.length}>
                  {completed.map(entry => (
                    <CardListItem
                      key={entry.id}
                      className="bg-muted/30"
                      title={<span className="line-through">{entry.products.name}</span>}
                      status={
                        <EntryCheckbox
                          checked
                          label={`Mark ${entry.products.name} pending`}
                          onToggle={() => toggleEntry(entry)}
                        />
                      }
                      check={
                        <span className="flex items-center gap-1.5">
                          <span>{entry.quantity_needed}</span>
                          {entry.products.unit && <span>{entry.products.unit}</span>}
                        </span>
                      }
                      time={<RemoveButton name={entry.products.name} onRemove={() => deleteEntry(entry.id)} />}
                    />
                  ))}
                </CardListGroup>
              </>
            )}
          </CardList>
        </>
      )}
    </div>
  )
}
