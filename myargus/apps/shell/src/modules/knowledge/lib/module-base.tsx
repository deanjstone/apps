import { createContext, useCallback, useContext, type ComponentProps } from 'react'
import { Link, useLocation } from 'react-router-dom'

// Where the shell mounted the module (`/knowledge`): every in-module link and navigation is written
// as a module-relative path (`/chat/abc`) and resolved here, so no path of the module is typed twice
// and a page rendered on its own (a test, the harness) links at the root.
const ModuleBase = createContext('')

export const ModuleBaseProvider = ModuleBase.Provider

export function moduleHref(base: string, path: string): string {
  return path === '/' ? base || '/' : `${base}${path}`
}

export function useModuleHref(): (path: string) => string {
  const base = useContext(ModuleBase)
  return useCallback((path: string) => moduleHref(base, path), [base])
}

// The module's own path from the router: the location minus the part the shell's `/<path>/*`
// route matched with the splat.
export function moduleBase(pathname: string, splat: string | undefined): string {
  const inside = splat ?? ''
  return pathname.slice(0, pathname.length - inside.length).replace(/\/+$/, '')
}

// A react-router Link whose `to` is a module-relative path.
export function ModuleLink({ to, ...props }: Omit<ComponentProps<typeof Link>, 'to'> & { to: string }) {
  const href = useModuleHref()
  return <Link to={href(to)} {...props} />
}

// The location inside the module: the pathname with the module's own path cut off (`/chat/abc`,
// `/` for the module's root).
export function useModulePathname(): string {
  const base = useContext(ModuleBase)
  const { pathname } = useLocation()
  const inside = base && pathname.startsWith(base) ? pathname.slice(base.length) : pathname
  return inside === '' ? '/' : inside
}
