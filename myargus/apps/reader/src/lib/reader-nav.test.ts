import { describe, expect, it } from 'vitest'
import { navFor, routerPathFor, sections, SETTINGS_HREF } from './reader-nav'

describe('reader sections', () => {
  it('has only the library, as a link under /reader/, so the shell draws no tab bar', () => {
    expect(sections.map(({ id, label, href }) => [id, label, href])).toEqual([['library', 'Library', '/reader/']])
  })

  it('keeps Settings at a /reader/ link the header opens', () => {
    expect(SETTINGS_HREF).toBe('/reader/settings')
  })
})

describe('routerPathFor', () => {
  it.each([
    ['/reader/', '/'],
    ['/reader', '/'],
    ['/reader/settings', '/settings'],
    ['/reader/article/a1', '/article/a1'],
  ])('turns the reader link %s into the in-app route %s', (href, route) => {
    expect(routerPathFor(href)).toBe(route)
  })

  it.each(['/', '/briefings/', '/readerx/', 'https://budget.example.invalid', 'https://example.com/reader/'])(
    'leaves %s to a full page load',
    (href) => {
      expect(routerPathFor(href)).toBeNull()
    },
  )
})

describe('navFor', () => {
  it('marks the library on the home route', () => {
    expect(navFor('/')).toEqual({ activeSectionId: 'library' })
  })

  it('offers a way back to the library from settings, with or without a trailing slash', () => {
    const settings = { activeSectionId: 'library', back: { href: '/reader/', label: 'Back to library' } }
    expect(navFor('/settings')).toEqual(settings)
    expect(navFor('/settings/')).toEqual(settings)
  })

  it('keeps the library active on an article and offers a way back to it', () => {
    expect(navFor('/article/a1')).toEqual({
      activeSectionId: 'library',
      back: { href: '/reader/', label: 'Back to library' },
    })
  })
})
