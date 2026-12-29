// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { SECTIONS, navFor } from './knowledge-nav'

describe('SECTIONS', () => {
  it('lists the four sections in layout order', () => {
    expect(SECTIONS.map(({ id, href }) => [id, href])).toEqual([
      ['search', '/'],
      ['entities', '/entities'],
      ['live-notes', '/live-notes'],
      ['settings', '/settings'],
    ])
  })
})

describe('navFor', () => {
  it.each([
    ['/', 'search'],
    ['/entities', 'entities'],
    ['/live-notes', 'live-notes'],
    ['/settings', 'settings'],
  ])('marks %s as the %s section', (pathname, id) => {
    expect(navFor(pathname)).toEqual({ activeSectionId: id })
  })

  it('ignores a trailing slash', () => {
    expect(navFor('/entities/').activeSectionId).toBe('entities')
  })

  it('falls back to Search for a removed page', () => {
    expect(navFor('/graph')).toEqual({ activeSectionId: 'search' })
    expect(navFor('/timeline')).toEqual({ activeSectionId: 'search' })
  })

  it('puts a chat under Search, with a way back to it', () => {
    expect(navFor('/chat/claude:abc')).toEqual({ activeSectionId: 'search', back: { href: '/', label: 'Back to search' } })
  })

  it('puts an entity under Entities, with a way back to the list', () => {
    expect(navFor('/entity/e1')).toEqual({ activeSectionId: 'entities', back: { href: '/entities', label: 'Back to entities' } })
  })

  it('puts a live note under Live notes, with a way back to the list', () => {
    expect(navFor('/live-notes/n1')).toEqual({ activeSectionId: 'live-notes', back: { href: '/live-notes', label: 'Back to live notes' } })
  })

  it('falls back to Search for a route it does not know', () => {
    expect(navFor('/nowhere')).toEqual({ activeSectionId: 'search' })
  })
})
