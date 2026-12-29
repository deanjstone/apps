const SHELL_PATHS = new Set(['/', '/index.html', '/sw.js'])

// `index.html` and the service worker are served `no-store` so a new release is picked up promptly
//. A page the SPA fallback answers for any other path is the same
// `index.html`, so every successful HTML response counts. A hashed asset keeps whatever cache header
// the assets binding gave it, and an error response is left as it is.
export const withShellHeaders = (request: Request, response: Response): Response => {
  if (!response.ok) return response
  const isHtml = (response.headers.get('content-type') ?? '').toLowerCase().includes('text/html')
  if (!isHtml && !SHELL_PATHS.has(new URL(request.url).pathname)) return response

  const headers = new Headers(response.headers)
  headers.set('cache-control', 'no-store')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
