import { describe, expect, it } from 'vitest'
import { ROUTES, SECTIONS, hrefFor, routeFromHash } from './nav'

describe('routeFromHash', () => {
  it.each(ROUTES)('reads #%s', (route) => {
    expect(routeFromHash(`#${route}`)).toBe(route)
  })

  it.each(['', '#', '#nope', '#ITEMS', '#items/extra'])('falls back to Items for %j', (hash) => {
    expect(routeFromHash(hash)).toBe('items')
  })
})

describe('SECTIONS', () => {
  it('puts the daily pages in the four tabs and the set-up pages under More', () => {
    expect(SECTIONS.map(({ id }) => id)).toEqual(['items', 'products', 'lowstock', 'shopping', 'locations', 'categories', 'settings'])
  })

  it('links every route by hash, so a tap changes the hash and not the page', () => {
    expect(Object.fromEntries(SECTIONS.map(({ id, href }) => [id, href]))).toEqual({
      items: '#items',
      products: '#products',
      lowstock: '#lowstock',
      shopping: '#shopping',
      locations: '#locations',
      categories: '#categories',
      settings: '#settings',
    })
  })

  it('covers every route', () => {
    expect(SECTIONS.map(({ id }) => id).sort()).toEqual([...ROUTES].sort())
  })

  it('builds an href from a route', () => {
    expect(hrefFor('lowstock')).toBe('#lowstock')
  })
})
