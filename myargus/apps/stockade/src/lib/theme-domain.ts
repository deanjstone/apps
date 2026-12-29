import { COOKIE_DOMAIN } from '@/lib/links'

// The theme cookie is shared across every app on the registry domain. Anywhere else
// (localhost, a Pages preview) the browser would drop a cookie scoped to a domain the
// page is not on, so the choice stays host-only and falls back to localStorage.
export function themeCookieDomain(hostname: string): string | undefined {
  const host = hostname.toLowerCase()
  return host === COOKIE_DOMAIN.slice(1) || host.endsWith(COOKIE_DOMAIN) ? COOKIE_DOMAIN : undefined
}
