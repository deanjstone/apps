import { NAV_MODULES } from '@/modules/registry'
import type { NavModule } from '@/modules/types'

// The fixed sections plus a module's id from edge/modules.yaml (each mounted module).
export type SectionId = string

export interface Section {
  id: SectionId
  label: string
  href: string
}

export interface ShellNav {
  activeSectionId: SectionId
  back?: { href: string; label: string }
}

const HOME: Section = { id: 'home', label: 'Home', href: '/' }
const SETTINGS: Section = { id: 'settings', label: 'Settings', href: '/settings' }

const toSection = ({ id, label, path }: NavModule): Section => ({ id, label, href: path })

// The first four become the phone's tabs; the rest wait under More. Home and the modules come from
// edge/modules.yaml (through the mount registry), so a module line adds its entry here and nothing else.
// Profile is reached from the avatar in the top bar, not from More.
export function sectionsFor(modules: readonly NavModule[] = NAV_MODULES): Section[] {
  const served = modules.filter(({ served: by }) => by === 'shell').map(toSection)
  const mounted = modules.filter(({ served: by }) => by === 'mount').map(toSection)
  return [HOME, ...served, ...mounted, SETTINGS]
}

const isUnder = (path: string, base: string) => path === base || path.startsWith(`${base}/`)

// Routes the shell itself serves. Anything else under the shell origin (/reader/,
// and a listed module nothing has mounted yet: /briefings/) is a separate
// app in the same Pages deploy and needs a full page load, not a client-side navigation.
export function isShellPath(href: string, modules: readonly NavModule[] = NAV_MODULES): boolean {
  if (href === '/' || href === '/profile' || href === '/settings/passkeys') return true
  if (modules.some(({ path }) => isUnder(href, path))) return true
  return sectionsFor(modules).some((section) => section.href === href)
}

export function navFor(pathname: string, modules: readonly NavModule[] = NAV_MODULES): ShellNav {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (path === '/profile') return { activeSectionId: 'profile', back: { href: '/', label: 'Back to Home' } }
  if (path.startsWith('/settings/')) return { activeSectionId: 'settings', back: { href: '/settings', label: 'Back to Settings' } }
  const section = sectionsFor(modules).find(({ href }) => (href === '/' ? path === '/' : isUnder(path, href)))
  return { activeSectionId: section?.id ?? 'home' }
}
