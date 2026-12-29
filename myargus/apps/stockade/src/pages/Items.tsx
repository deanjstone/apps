import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useRealtimeRefresh } from '../lib/realtime'
import { currentUserId, saveAttachment, uploadPhoto } from '../lib/shared'
import EntityPhoto from '../components/EntityPhoto'
import { CategorySelect, LocationSelect, useLookups } from '../components/lookups'
import type { Item } from '../lib/types'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'
import RowActions from '../components/RowActions'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'

interface FormState {
  name: string
  categoryId: string
  locationId: string
  serial: string
  purchaseDate: string
  price: string
  warranty: string
  notes: string
}

const EMPTY: FormState = {
  name: '', categoryId: '', locationId: '', serial: '',
  purchaseDate: '', price: '', warranty: '', notes: '',
}

function toForm(item: Item): FormState {
  return {
    name: item.name,
    categoryId: item.category_id ?? '',
    locationId: item.location_id ?? '',
    serial: item.serial_number ?? '',
    purchaseDate: item.purchase_date ?? '',
    price: item.purchase_price != null ? String(item.purchase_price) : '',
    warranty: item.warranty_date ?? '',
    notes: item.notes ?? '',
  }
}

export default function Items() {
  const { locations, categories } = useLookups()
  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [photoVersion, setPhotoVersion] = useState(0)
  const nameRef = useRef<HTMLInputElement>(null)
  const photoRef = useRef<HTMLInputElement>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useRealtimeRefresh(['items'], () => setReloadKey(k => k + 1))

  useEffect(() => {
    let active = true
    supabase
      .from('items')
      .select('*')
      .order('created_at', { ascending: false })
      .then(({ data, error: err }) => {
        if (!active) return
        if (err) setError(err.message)
        else setItems(data ?? [])
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [reloadKey])

  useEffect(() => {
    if (formOpen) nameRef.current?.focus()
  }, [formOpen])

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm(f => ({ ...f, [key]: value }))

  function openForm(item?: Item) {
    setEditingId(item?.id ?? null)
    setForm(item ? toForm(item) : EMPTY)
    if (photoRef.current) photoRef.current.value = ''
    setPhotoError(null)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setForm(EMPTY)
    setPhotoError(null)
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this item?')) return
    const { error: err } = await supabase.from('items').delete().eq('id', id)
    if (err) {
      setError(err.message)
      return
    }
    setItems(prev => prev.filter(i => i.id !== id))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setPhotoError(null)

    const payload = {
      name: form.name.trim(),
      category_id: form.categoryId || null,
      location_id: form.locationId || null,
      serial_number: form.serial.trim() || null,
      purchase_date: form.purchaseDate || null,
      purchase_price: form.price ? Number(form.price) : null,
      warranty_date: form.warranty || null,
      notes: form.notes.trim() || null,
    }

    let saved: Item
    if (editingId) {
      const { data, error: err } = await supabase
        .from('items').update(payload).eq('id', editingId).select().single()
      if (err) { setError(err.message); return }
      saved = data
      setItems(prev => prev.map(i => (i.id === editingId ? saved : i)))
    } else {
      const userId = await currentUserId()
      if (!userId) { setError('Not signed in'); return }
      const { data, error: err } = await supabase
        .from('items').insert({ ...payload, user_id: userId }).select().single()
      if (err) { setError(err.message); return }
      saved = data
      setItems(prev => [saved, ...prev])
    }

    const photoFile = photoRef.current?.files?.[0]
    if (photoFile) {
      try {
        const path = await uploadPhoto(photoFile, saved.user_id, 'item', saved.id)
        await saveAttachment('item', saved.id, path)
        setPhotoVersion(v => v + 1)
      } catch (err) {
        // The row is saved: stay in edit mode on it so a retry updates it instead of inserting again.
        setEditingId(saved.id)
        setPhotoError(`Saved, but the photo didn't upload: ${err instanceof Error ? err.message : String(err)}`)
        return
      }
    }

    closeForm()
  }

  return (
    <div>
      <PageHeader
        className="mb-6"
        title="Items"
        actions={
          <Button type="button" onClick={() => openForm()}>
            + Add item
          </Button>
        }
      />

      {formOpen && (
        <div className="mb-6 bg-card border border-border rounded-xl p-5">
          <h2 className="text-base font-medium text-foreground mb-4">
            {editingId ? 'Edit item' : 'New item'}
          </h2>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <Label htmlFor="item-name" className="mb-1 text-muted-foreground">Name *</Label>
              <Input id="item-name" ref={nameRef} type="text" required value={form.name}
                onChange={e => set('name', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="item-category" className="mb-1 text-muted-foreground">Category</Label>
              <CategorySelect id="item-category" value={form.categoryId}
                onChange={v => set('categoryId', v)} categories={categories} filter="item" />
            </div>
            <div>
              <Label htmlFor="item-location" className="mb-1 text-muted-foreground">Location</Label>
              <LocationSelect id="item-location" value={form.locationId}
                onChange={v => set('locationId', v)} locations={locations} />
            </div>
            <div>
              <Label htmlFor="item-serial" className="mb-1 text-muted-foreground">Serial number</Label>
              <Input id="item-serial" type="text" value={form.serial}
                onChange={e => set('serial', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="item-purchase-date" className="mb-1 text-muted-foreground">Purchase date</Label>
              <Input id="item-purchase-date" type="date" value={form.purchaseDate}
                onChange={e => set('purchaseDate', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="item-price" className="mb-1 text-muted-foreground">Purchase price</Label>
              <Input id="item-price" type="number" step="0.01" min="0" value={form.price}
                onChange={e => set('price', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="item-warranty" className="mb-1 text-muted-foreground">Warranty expires</Label>
              <Input id="item-warranty" type="date" value={form.warranty}
                onChange={e => set('warranty', e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="item-notes" className="mb-1 text-muted-foreground">Notes</Label>
              <Textarea id="item-notes" rows={2} value={form.notes}
                onChange={e => set('notes', e.target.value)} className="resize-none" />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="item-photo" className="mb-1 text-muted-foreground">Photo</Label>
              <Input id="item-photo" ref={photoRef} type="file" accept="image/*" />
            </div>
            {photoError && <p role="alert" className="sm:col-span-2 text-sm text-destructive">{photoError}</p>}
            <div className="sm:col-span-2 flex gap-2">
              <Button type="submit">Save</Button>
              <Button type="button" onClick={closeForm} variant="ghost" className="text-muted-foreground">Cancel</Button>
            </div>
          </form>
        </div>
      )}

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">No items yet. Add your first one.</p>
      ) : (
        <CardList>
          <CardListGroup heading="Items" count={items.length}>
            {items.map(item => {
              const category = categories.find(c => c.id === item.category_id)
              const location = locations.find(l => l.id === item.location_id)
              const details = [
                location?.name,
                item.serial_number && `S/N: ${item.serial_number}`,
                item.purchase_date && `Bought: ${item.purchase_date}`,
                item.warranty_date && `Warranty: ${item.warranty_date}`,
                item.notes,
              ].filter(Boolean).join(' · ')
              return (
                <CardListItem
                  key={item.id}
                  title={<>
                    <EntityPhoto
                      entityType="item"
                      entityId={item.id}
                      alt={item.name}
                      refreshKey={photoVersion}
                      className="mr-2 inline-flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted align-middle text-muted-foreground"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                    </EntityPhoto>
                    {item.name}
                  </>}
                  status={category ? <Badge variant="secondary">{category.name}</Badge> : undefined}
                  branch={details ? <span title={details}>{details}</span> : undefined}
                  check={item.purchase_price != null ? `$${Number(item.purchase_price).toFixed(2)}` : undefined}
                  time={<RowActions onEdit={() => openForm(item)} onDelete={() => handleDelete(item.id)} />}
                />
              )
            })}
          </CardListGroup>
        </CardList>
      )}
    </div>
  )
}
