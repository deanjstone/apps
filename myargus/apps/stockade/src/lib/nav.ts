export type Route = 'items' | 'products' | 'locations' | 'categories' | 'lowstock' | 'shopping' | 'settings'

export const ROUTES: Route[] = ['items', 'products', 'locations', 'categories', 'lowstock', 'shopping', 'settings']

export interface Section {
  id: Route
  label: string
  href: string
}

export const hrefFor = (route: Route) => `#${route}`

const section = (id: Route, label: string): Section => ({ id, label, href: hrefFor(id) })

// The first four become the phone's tabs; the rest wait under More. Items, Products, Low
// Stock and Shopping are the daily pages, so the set-up pages (Locations, Categories) and
// Settings go to More.
export const SECTIONS: Section[] = [
  section('items', 'Items'),
  section('products', 'Products'),
  section('lowstock', 'Low Stock'),
  section('shopping', 'Shopping'),
  section('locations', 'Locations'),
  section('categories', 'Categories'),
  section('settings', 'Settings'),
]

// Stockade routes by hash, so the page never reloads. An unknown or empty hash is Items.
export function routeFromHash(hash: string): Route {
  const name = hash.replace(/^#/, '')
  return ROUTES.find((route) => route === name) ?? 'items'
}
