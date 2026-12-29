const SHARED_DOMAIN = 'example.com'

// The theme cookie is shared across every app on the shared domain on the device. Anywhere else
// (localhost, a Pages preview) the browser would drop a cookie scoped to a domain the
// page is not on, so the choice stays host-only and falls back to localStorage.
export function themeCookieDomain(hostname: string): string | undefined {
  const host = hostname.toLowerCase()
  return host === SHARED_DOMAIN || host.endsWith(`.${SHARED_DOMAIN}`) ? `.${SHARED_DOMAIN}` : undefined
}
