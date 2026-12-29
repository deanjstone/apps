import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { buildLocationTree, currentUserId, locationSubtreeIds } from '../lib/shared'
import type { Location } from '../lib/types'
import { Button } from '@/components/ui/button'
import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'
import RowActions from '../components/RowActions'
import { PageHeader } from '@/components/page-header'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface FormState {
  name: string
  parentId: string
  icon: string
}

const EMPTY_FORM: FormState = { name: '', parentId: '', icon: '' }

export default function Locations() {
  const [locations, setLocations] = useState<Location[]>([])
  const [loading, setLoading] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [error, setError] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    supabase
      .from('locations')
      .select('*')
      .order('name')
      .then(({ data, error: err }) => {
        if (!active) return
        if (err) setError(err.message)
        else setLocations(data ?? [])
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const tree = useMemo(() => buildLocationTree(locations), [locations])
  const byId = useMemo(() => new Map(locations.map(l => [l.id, l])), [locations])
  const parentOptions = useMemo(() => {
    if (!editingId) return locations
    const excluded = locationSubtreeIds(locations, editingId)
    return locations.filter(l => !excluded.has(l.id))
  }, [locations, editingId])

  function openForm(location?: Location) {
    setEditingId(location?.id ?? null)
    setForm({
      name: location?.name ?? '',
      parentId: location?.parent_id ?? '',
      icon: location?.icon ?? '',
    })
    setFormOpen(true)
  }

  useEffect(() => {
    if (formOpen) nameRef.current?.focus()
  }, [formOpen])

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setForm(EMPTY_FORM)
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this location?')) return
    const { error: err } = await supabase.from('locations').delete().eq('id', id)
    if (err) {
      setError(err.message)
      return
    }
    setLocations(prev => prev.filter(l => l.id !== id))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    const payload = {
      name: form.name.trim(),
      parent_id: form.parentId || null,
      icon: form.icon.trim() || null,
    }

    if (editingId) {
      const { data, error: err } = await supabase
        .from('locations')
        .update(payload)
        .eq('id', editingId)
        .select()
        .single()
      if (err) {
        setError(err.message)
        return
      }
      setLocations(prev => prev.map(l => (l.id === editingId ? data : l)))
    } else {
      const userId = await currentUserId()
      if (!userId) {
        setError('Not signed in')
        return
      }
      const { data, error: err } = await supabase
        .from('locations')
        .insert({ ...payload, user_id: userId })
        .select()
        .single()
      if (err) {
        setError(err.message)
        return
      }
      setLocations(prev => [...prev, data])
    }

    closeForm()
  }

  return (
    <div>
      <PageHeader
        className="mb-6"
        title="Locations"
        actions={
          <Button type="button" onClick={() => openForm()}>
            + Add location
          </Button>
        }
      />

      {formOpen && (
        <div className="mb-6 bg-card border border-border rounded-xl p-5">
          <h2 className="text-base font-medium text-foreground mb-4">
            {editingId ? 'Edit location' : 'New location'}
          </h2>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="location-name" className="mb-1 text-muted-foreground">
                Name *
              </Label>
              <Input
                id="location-name"
                ref={nameRef}
                type="text"
                required
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="location-parent" className="mb-1 text-muted-foreground">
                Parent location
              </Label>
              <select
                id="location-parent"
                value={form.parentId}
                onChange={e => setForm(f => ({ ...f, parentId: e.target.value }))}
                className="w-full px-3 py-2 border border-input bg-muted rounded-lg text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-ring"
              >
                <option value="">— none (top level) —</option>
                {parentOptions.map(l => (
                  <option key={l.id} value={l.id}>
                    {l.icon ? `${l.icon} ${l.name}` : l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="location-icon" className="mb-1 text-muted-foreground">
                Icon
              </Label>
              <Input
                id="location-icon"
                type="text"
                placeholder="e.g. 🏠 🛋 📦"
                value={form.icon}
                onChange={e => setForm(f => ({ ...f, icon: e.target.value }))}
              />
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

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : tree.length === 0 ? (
        <p className="text-muted-foreground text-sm">No locations yet. Add your first one.</p>
      ) : (
        <CardList>
          <CardListGroup heading="Locations" count={tree.length}>
            {tree.map(node => {
              const parentName = node.parent_id ? (byId.get(node.parent_id)?.name ?? '') : ''
              const indent = node.depth * 1.5
              return (
                <CardListItem
                  key={node.id}
                  style={{ marginLeft: `${indent}rem`, width: `calc(100% - ${indent}rem)` }}
                  title={node.name}
                  status={<span aria-hidden="true">{node.icon || '📍'}</span>}
                  branch={parentName || undefined}
                  time={<RowActions onEdit={() => openForm(byId.get(node.id))} onDelete={() => handleDelete(node.id)} />}
                />
              )
            })}
          </CardListGroup>
        </CardList>
      )}
    </div>
  )
}
