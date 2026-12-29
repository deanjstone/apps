import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { currentUserId } from '../lib/shared'
import type { Category, CategoryType } from '../lib/types'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'
import RowActions from '../components/RowActions'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Toggle } from '@/components/ui/toggle'

const TYPE_LABELS: Record<CategoryType, string> = {
  item: 'Items only',
  product: 'Products only',
  both: 'Items & Products',
}

const TYPE_VARIANTS: Record<CategoryType, 'secondary' | 'outline' | 'default'> = {
  item: 'secondary',
  product: 'outline',
  both: 'default',
}

const FILTERS: Array<{ value: 'all' | CategoryType; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'item', label: 'Items' },
  { value: 'product', label: 'Products' },
  { value: 'both', label: 'Both' },
]

export default function Categories() {
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'all' | CategoryType>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState<CategoryType>('both')
  const [error, setError] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    supabase
      .from('categories')
      .select('*')
      .order('name')
      .then(({ data, error: err }) => {
        if (!active) return
        if (err) setError(err.message)
        else setCategories(data ?? [])
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (formOpen) nameRef.current?.focus()
  }, [formOpen])

  function openForm(category?: Category) {
    setEditingId(category?.id ?? null)
    setName(category?.name ?? '')
    setType(category?.type ?? 'both')
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setName('')
    setType('both')
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this category?')) return
    const { error: err } = await supabase.from('categories').delete().eq('id', id)
    if (err) {
      setError(err.message)
      return
    }
    setCategories(prev => prev.filter(c => c.id !== id))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const payload = { name: name.trim(), type }

    if (editingId) {
      const { data, error: err } = await supabase
        .from('categories')
        .update(payload)
        .eq('id', editingId)
        .select()
        .single()
      if (err) {
        setError(err.message)
        return
      }
      setCategories(prev => prev.map(c => (c.id === editingId ? data : c)))
    } else {
      const userId = await currentUserId()
      if (!userId) {
        setError('Not signed in')
        return
      }
      const { data, error: err } = await supabase
        .from('categories')
        .insert({ ...payload, user_id: userId })
        .select()
        .single()
      if (err) {
        setError(err.message)
        return
      }
      setCategories(prev => [...prev, data])
    }
    closeForm()
  }

  const filtered = filter === 'all' ? categories : categories.filter(c => c.type === filter)

  return (
    <div>
      <PageHeader
        className="mb-6"
        title="Categories"
        actions={
          <Button type="button" onClick={() => openForm()}>
            + Add category
          </Button>
        }
      />

      {formOpen && (
        <div className="mb-6 bg-card border border-border rounded-xl p-5">
          <h2 className="text-base font-medium text-foreground mb-4">
            {editingId ? 'Edit category' : 'New category'}
          </h2>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="category-name" className="mb-1 text-muted-foreground">
                Name *
              </Label>
              <Input
                id="category-name"
                ref={nameRef}
                type="text"
                required
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="category-type" className="mb-1 text-muted-foreground">
                Applies to *
              </Label>
              <select
                id="category-type"
                required
                value={type}
                onChange={e => setType(e.target.value as CategoryType)}
                className="w-full px-3 py-2 border border-input bg-muted rounded-lg text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-ring"
              >
                <option value="both">Items &amp; Products</option>
                <option value="item">Items only</option>
                <option value="product">Products only</option>
              </select>
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <Button
                type="submit"
               
              >
                Save
              </Button>
              <Button
                type="button"
                onClick={closeForm}
                variant="ghost" className="text-muted-foreground"
              >
                Cancel
              </Button>
            </div>
          </form>
        </div>
      )}

      <div className="mb-4 flex gap-2">
        {FILTERS.map(f => (
          <Toggle
            key={f.value}
            pressed={filter === f.value}
            onPressedChange={() => setFilter(f.value)}
            size="sm"
            className="h-auto rounded-full px-3 py-1.5 text-2xs text-muted-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          >
            {f.label}
          </Toggle>
        ))}
      </div>

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : filtered.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No categories{filter !== 'all' ? ' for this filter' : ' yet. Add your first one'}.
        </p>
      ) : (
        <CardList>
          <CardListGroup heading="Categories" count={filtered.length}>
            {filtered.map(c => (
              <CardListItem
                key={c.id}
                title={c.name}
                status={<Badge variant={TYPE_VARIANTS[c.type]}>{TYPE_LABELS[c.type]}</Badge>}
                time={<RowActions onEdit={() => openForm(c)} onDelete={() => handleDelete(c.id)} />}
              />
            ))}
          </CardListGroup>
        </CardList>
      )}
    </div>
  )
}
