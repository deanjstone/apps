export type SectionId = 'library'

export interface Section {
  id: SectionId
  label: string
  href: string
}

export interface ReaderNav {
  activeSectionId: SectionId
  back?: { href: string; label: string }
}

// The reader is served at the shell origin under /reader/ and its router's basename is /reader. Links
// the shell frame draws carry that full path, so the same link works as a router route
// here and as a plain URL from the app switcher or a bookmark.
const BASE = '/reader'

// One section, so the shell draws no tab bar. Settings opens from the header (ReaderShell).
export const sections: Section[] = [{ id: 'library', label: 'Library', href: `${BASE}/` }]

export const SETTINGS_HREF = `${BASE}/settings`

/** The in-app route for a link under /reader/, or null for anything that needs a page load. */
export function routerPathFor(href: string): string | null {
  if (href === BASE) return '/'
  return href.startsWith(`${BASE}/`) ? href.slice(BASE.length) : null
}

export function navFor(pathname: string): ReaderNav {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (path.startsWith('/article/')) return { activeSectionId: 'library', back: { href: sections[0].href, label: 'Back to library' } }
  if (path === '/settings') return { activeSectionId: 'library', back: { href: sections[0].href, label: 'Back to library' } }
  return { activeSectionId: 'library' }
}
