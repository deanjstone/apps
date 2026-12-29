import { useEffect, useState } from 'react'
import { buildLocationTree, categoriesFor, fetchCategories, fetchLocations, indentLabel } from '../lib/shared'
import type { Category, Location } from '../lib/types'

export function useLookups() {
  const [locations, setLocations] = useState<Location[]>([])
  const [categories, setCategories] = useState<Category[]>([])

  useEffect(() => {
    let active = true
    Promise.all([fetchLocations(), fetchCategories()])
      .then(([l, c]) => {
        if (!active) return
        setLocations(l)
        setCategories(c)
      })
      .catch((err: unknown) => {
        console.error('Failed to load locations and categories', err)
      })
    return () => {
      active = false
    }
  }, [])

  return { locations, categories }
}

// Native <select>, styled to match the registry Input: the registry's Select is a custom
// listbox, not a drop-in for a form select.
const SELECT_CLASS =
  'h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30 [&>option]:bg-popover'

interface SelectProps {
  id: string
  value: string
  onChange: (value: string) => void
}

export function CategorySelect({
  id,
  value,
  onChange,
  categories,
  filter,
}: SelectProps & { categories: Category[]; filter: 'item' | 'product' }) {
  return (
    <select id={id} value={value} onChange={e => onChange(e.target.value)} className={SELECT_CLASS}>
      <option value="">— none —</option>
      {categoriesFor(categories, filter).map(c => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  )
}

export function LocationSelect({
  id,
  value,
  onChange,
  locations,
}: SelectProps & { locations: Location[] }) {
  return (
    <select id={id} value={value} onChange={e => onChange(e.target.value)} className={SELECT_CLASS}>
      <option value="">— none —</option>
      {buildLocationTree(locations).map(l => (
        <option key={l.id} value={l.id}>
          {indentLabel(l.name, l.depth)}
        </option>
      ))}
    </select>
  )
}
