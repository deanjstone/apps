import { describe, expect, it } from 'vitest'
import type { NavModule } from '@/modules/types'
import { isShellPath, navFor, sectionsFor } from './shell-nav'

// The fixed sections, with no module mounted: the real registry mounts modules as their merge tickets land.
const NO_MOUNTS: NavModule[] = []

describe('sectionsFor', () => {
  it('lists the sections in tab order, ending with Settings', () => {
    expect(sectionsFor(NO_MOUNTS).map(({ id }) => id)).toEqual(['home', 'settings'])
  })

  it('lists the mounted modules after Home in the order of edge/modules.yaml', () => {
    expect(sectionsFor().map(({ id, href, label }) => [id, href, label])).toEqual(expect.arrayContaining([['briefings', '/briefings', 'Briefings'], ['jobs', '/jobs', 'Jobs'], ['knowledge', '/knowledge', 'Knowledge']]))
    expect(sectionsFor().map(({ id }) => id)).toEqual(['home', 'briefings', 'knowledge', 'jobs', 'settings'])
  })

  it('points every section at its route', () => {
    expect(Object.fromEntries(sectionsFor(NO_MOUNTS).map(({ id, href }) => [id, href]))).toEqual({
      home: '/',
      settings: '/settings',
    })
  })
})

describe('navFor', () => {
  it.each([
    ['/', 'home'],
    ['/jobs', 'jobs'],
    ['/jobs/', 'jobs'],
    ['/settings', 'settings'],
  ])('marks %s as the %s section with no back link', (pathname, activeSectionId) => {
    expect(navFor(pathname)).toEqual({ activeSectionId })
  })

  it('keeps Profile out of the sections and gives it a back link to Home', () => {
    expect(navFor('/profile')).toEqual({
      activeSectionId: 'profile',
      back: { href: '/', label: 'Back to Home' },
    })
  })

  it('keeps passkeys under Settings and links back to it', () => {
    expect(navFor('/settings/passkeys')).toEqual({
      activeSectionId: 'settings',
      back: { href: '/settings', label: 'Back to Settings' },
    })
  })

})

describe('isShellPath', () => {
  it.each(['/', '/profile', '/settings', '/settings/passkeys'])(
    'routes %s inside the shell',
    (href) => {
      expect(isShellPath(href)).toBe(true)
    },
  )

  it.each(['/workflows', '/map', '/admin/users'])('no longer routes the removed page %s inside the shell', (href) => {
    expect(isShellPath(href)).toBe(false)
  })

  // briefings, jobs and knowledge are modules of this SPA now, so their paths are shell paths.
  it.each(['/briefings', '/briefings/', '/briefings/deep', '/jobs', '/jobs/', '/knowledge', '/knowledge/', '/knowledge/entities'])('routes the mounted module path %s inside the shell', (href) => {
    expect(isShellPath(href)).toBe(true)
  })

  it.each(['/reader/', 'https://budget.example.invalid'])('loads %s as a separate page', (href) => {
    expect(isShellPath(href)).toBe(false)
  })
})

describe('mounted modules in the nav', () => {
  const MODULES: NavModule[] = [
    { host: 'example.invalid', id: 'notes', path: '/notes', label: 'Notes', served: 'shell' },
    { host: 'example.invalid', id: 'throwaway', path: '/throwaway', label: 'Throwaway', served: 'mount' },
  ]

  it('takes the shell-served modules ahead of the mounted ones, labelled from the file', () => {
    expect(sectionsFor(MODULES).map(({ id, label }) => [id, label])).toEqual([
      ['home', 'Home'],
      ['notes', 'Notes'],
      ['throwaway', 'Throwaway'],
      ['settings', 'Settings'],
    ])
  })

  it('adds a nav entry for a module line and nothing else', () => {
    const more: NavModule[] = [...MODULES, { host: 'example.invalid', id: 'extra', path: '/extra', label: 'Extra', served: 'mount' }]
    expect(sectionsFor(more).map(({ id }) => id)).toEqual(
      [...sectionsFor(MODULES).map(({ id }) => id).slice(0, 3), 'extra', 'settings'],
    )
  })

  it.each(['/throwaway', '/throwaway/deep/page', '/throwaway/'])('marks %s as the module section with no back link', (pathname) => {
    expect(navFor(pathname, MODULES)).toEqual({ activeSectionId: 'throwaway' })
  })

  it('does not match a path that only starts with the module path', () => {
    expect(navFor('/throwaways', MODULES)).toEqual({ activeSectionId: 'home' })
  })

  it.each(['/throwaway', '/throwaway/', '/throwaway/deep'])('routes %s inside the shell', (href) => {
    expect(isShellPath(href, MODULES)).toBe(true)
  })

  it('still loads a listed module nothing has mounted yet as a separate page', () => {
    expect(isShellPath('/jobs/', MODULES)).toBe(false)
  })
})
