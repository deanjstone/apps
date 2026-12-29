import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useRealtimeRefresh } from '../lib/realtime'
import { currentUserId, saveAttachment, uploadPhoto } from '../lib/shared'
import { lookupBarcode } from '../lib/lookup'
import BarcodeScanner from '../components/BarcodeScanner'
import EntityPhoto from '../components/EntityPhoto'
import { CategorySelect, LocationSelect, useLookups } from '../components/lookups'
import type { Product } from '../lib/types'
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
  barcode: string
  quantity: string
  unit: string
  minQty: string
  expiry: string
  notes: string
}

const EMPTY: FormState = {
  name: '', categoryId: '', locationId: '', barcode: '',
  quantity: '0', unit: '', minQty: '', expiry: '', notes: '',
}

function toForm(p: Product): FormState {
  return {
    name: p.name,
    categoryId: p.category_id ?? '',
    locationId: p.location_id ?? '',
    barcode: p.barcode ?? '',
    quantity: String(p.quantity),
    unit: p.unit ?? '',
    minQty: p.min_quantity != null ? String(p.min_quantity) : '',
    expiry: p.expiry_date ?? '',
    notes: p.notes ?? '',
  }
}

function StockBadge({ product }: { product: Product }) {
  if (product.min_quantity == null) return null
  const low = Number(product.quantity) <= Number(product.min_quantity)
  return <Badge variant={low ? 'destructive' : 'success'}>{low ? 'Low stock' : 'OK'}</Badge>
}

export default function Products() {
  const { locations, categories } = useLookups()
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [scanning, setScanning] = useState(false)
  const [photoVersion, setPhotoVersion] = useState(0)
  const nameRef = useRef<HTMLInputElement>(null)
  const photoRef = useRef<HTMLInputElement>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useRealtimeRefresh(['products'], () => setReloadKey(k => k + 1))

  useEffect(() => {
    let active = true
    supabase
      .from('products')
      .select('*')
      .order('created_at', { ascending: false })
      .then(({ data, error: err }) => {
        if (!active) return
        if (err) setError(err.message)
        else setProducts(data ?? [])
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

  function openForm(product?: Product) {
    setEditingId(product?.id ?? null)
    setForm(product ? toForm(product) : EMPTY)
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

  async function handleScan(barcode: string) {
    setScanning(false)
    setForm(f => ({ ...f, barcode }))
    const result = await lookupBarcode(barcode)
    if (result?.name) setForm(f => (f.name ? f : { ...f, name: result.name! }))
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this product?')) return
    const { error: err } = await supabase.from('products').delete().eq('id', id)
    if (err) {
      setError(err.message)
      return
    }
    setProducts(prev => prev.filter(p => p.id !== id))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setPhotoError(null)

    const payload = {
      name: form.name.trim(),
      category_id: form.categoryId || null,
      location_id: form.locationId || null,
      barcode: form.barcode.trim() || null,
      quantity: Number(form.quantity),
      unit: form.unit.trim() || null,
      min_quantity: form.minQty ? Number(form.minQty) : null,
      expiry_date: form.expiry || null,
      notes: form.notes.trim() || null,
    }

    let saved: Product
    if (editingId) {
      const { data, error: err } = await supabase
        .from('products').update(payload).eq('id', editingId).select().single()
      if (err) { setError(err.message); return }
      saved = data
      setProducts(prev => prev.map(p => (p.id === editingId ? saved : p)))
    } else {
      const userId = await currentUserId()
      if (!userId) { setError('Not signed in'); return }
      const { data, error: err } = await supabase
        .from('products').insert({ ...payload, user_id: userId }).select().single()
      if (err) { setError(err.message); return }
      saved = data
      setProducts(prev => [saved, ...prev])
    }

    const photoFile = photoRef.current?.files?.[0]
    if (photoFile) {
      try {
        const path = await uploadPhoto(photoFile, saved.user_id, 'product', saved.id)
        await saveAttachment('product', saved.id, path)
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
      {scanning && <BarcodeScanner onScan={handleScan} onCancel={() => setScanning(false)} />}

      <PageHeader
        className="mb-6"
        title="Products"
        actions={
          <Button type="button" onClick={() => openForm()}>
            + Add product
          </Button>
        }
      />

      {formOpen && (
        <div className="mb-6 bg-card border border-border rounded-xl p-5">
          <h2 className="text-base font-medium text-foreground mb-4">
            {editingId ? 'Edit product' : 'New product'}
          </h2>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <Label htmlFor="product-name" className="mb-1 text-muted-foreground">Name *</Label>
              <Input id="product-name" ref={nameRef} type="text" required value={form.name}
                onChange={e => set('name', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="product-category" className="mb-1 text-muted-foreground">Category</Label>
              <CategorySelect id="product-category" value={form.categoryId}
                onChange={v => set('categoryId', v)} categories={categories} filter="product" />
            </div>
            <div>
              <Label htmlFor="product-location" className="mb-1 text-muted-foreground">Location</Label>
              <LocationSelect id="product-location" value={form.locationId}
                onChange={v => set('locationId', v)} locations={locations} />
            </div>
            <div>
              <Label htmlFor="product-barcode" className="mb-1 text-muted-foreground">Barcode</Label>
              <div className="flex gap-2">
                <Input id="product-barcode" type="text" value={form.barcode}
                  onChange={e => set('barcode', e.target.value)}
                  className="flex-1" />
                <Button type="button" variant="outline" size="icon" onClick={() => setScanning(true)} title="Scan barcode"
                  className="text-muted-foreground">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
                  </svg>
                </Button>
              </div>
            </div>
            <div>
              <Label htmlFor="product-quantity" className="mb-1 text-muted-foreground">Quantity *</Label>
              <Input id="product-quantity" type="number" step="0.01" min="0" required value={form.quantity}
                onChange={e => set('quantity', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="product-unit" className="mb-1 text-muted-foreground">Unit</Label>
              <Input id="product-unit" type="text" placeholder="e.g. kg, L, pcs" value={form.unit}
                onChange={e => set('unit', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="product-min-qty" className="mb-1 text-muted-foreground">Min quantity</Label>
              <Input id="product-min-qty" type="number" step="0.01" min="0" value={form.minQty}
                onChange={e => set('minQty', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="product-expiry" className="mb-1 text-muted-foreground">Expiry date</Label>
              <Input id="product-expiry" type="date" value={form.expiry}
                onChange={e => set('expiry', e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="product-notes" className="mb-1 text-muted-foreground">Notes</Label>
              <Textarea id="product-notes" rows={2} value={form.notes}
                onChange={e => set('notes', e.target.value)} className="resize-none" />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="product-photo" className="mb-1 text-muted-foreground">Photo</Label>
              <Input id="product-photo" ref={photoRef} type="file" accept="image/*" />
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
      ) : products.length === 0 ? (
        <p className="text-muted-foreground text-sm">No products yet. Add your first one.</p>
      ) : (
        <CardList>
          <CardListGroup heading="Products" count={products.length}>
            {products.map(p => {
              const category = categories.find(c => c.id === p.category_id)
              const location = locations.find(l => l.id === p.location_id)
              const unit = p.unit ? ` ${p.unit}` : ''
              const details = [
                category?.name,
                location?.name,
                p.min_quantity != null && `Min: ${Number(p.min_quantity)}${unit}`,
                p.barcode && `Barcode: ${p.barcode}`,
                p.expiry_date && `Expires: ${p.expiry_date}`,
                p.notes,
              ].filter(Boolean).join(' · ')
              return (
                <CardListItem
                  key={p.id}
                  title={<>
                    <EntityPhoto
                      entityType="product"
                      entityId={p.id}
                      alt={p.name}
                      refreshKey={photoVersion}
                      className="mr-2 inline-flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted align-middle text-muted-foreground"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                    </EntityPhoto>
                    {p.name}
                  </>}
                  status={<StockBadge product={p} />}
                  branch={details ? <span title={details}>{details}</span> : undefined}
                  check={`${Number(p.quantity)}${unit}`}
                  time={<RowActions onEdit={() => openForm(p)} onDelete={() => handleDelete(p.id)} />}
                />
              )
            })}
          </CardListGroup>
        </CardList>
      )}
    </div>
  )
}
