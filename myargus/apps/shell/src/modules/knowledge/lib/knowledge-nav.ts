export type SectionId = 'search' | 'entities' | 'live-notes' | 'settings'

export interface Section {
  id: SectionId
  label: string
  href: string
}

export interface KnowledgeNav {
  activeSectionId: SectionId
  back?: { href: string; label: string }
}

// The module's sections, in the order the layout lists them. Search, Entities and Live notes are
// the working pages, and Settings is rarely opened. The hrefs are module-relative: the layout
// resolves them under the shell's mount.
export const SECTIONS: Section[] = [
  { id: 'search', label: 'Search', href: '/' },
  { id: 'entities', label: 'Entities', href: '/entities' },
  { id: 'live-notes', label: 'Live notes', href: '/live-notes' },
  { id: 'settings', label: 'Settings', href: '/settings' },
]

export function navFor(pathname: string): KnowledgeNav {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (path.startsWith('/chat/')) return { activeSectionId: 'search', back: { href: '/', label: 'Back to search' } }
  if (path.startsWith('/entity/')) return { activeSectionId: 'entities', back: { href: '/entities', label: 'Back to entities' } }
  if (path.startsWith('/live-notes/')) return { activeSectionId: 'live-notes', back: { href: '/live-notes', label: 'Back to live notes' } }
  const section = SECTIONS.find(({ href }) => href === path)
  return { activeSectionId: section?.id ?? 'search' }
}
