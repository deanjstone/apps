import { describe, expect, it } from 'vitest'
import { withShellHeaders } from '../src'

const request = (path: string) => new Request(`https://ops.example.invalid${path}`)

describe('withShellHeaders', () => {
  it.each(['/', '/index.html', '/sw.js'])('marks %s no-store', (path) => {
    const response = withShellHeaders(request(path), new Response('x', { headers: { 'content-type': 'text/html' } }))
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('marks an SPA fallback page no-store, whatever the path', () => {
    const response = withShellHeaders(request('/hub/briefings/today'), new Response('<html>', { headers: { 'content-type': 'text/html; charset=utf-8' } }))
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('leaves a hashed asset alone', () => {
    const origin = new Response('body{}', { headers: { 'content-type': 'text/css', 'cache-control': 'public, max-age=31536000, immutable' } })
    const response = withShellHeaders(request('/assets/index-abc123.css'), origin)
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  })

  it('keeps status and body when it adds the header', async () => {
    const response = withShellHeaders(request('/sw.js'), new Response('self.skipWaiting()', { status: 200, headers: { 'content-type': 'text/javascript' } }))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('self.skipWaiting()')
  })

  it('does not rewrite a 404', () => {
    const origin = new Response('no', { status: 404, headers: { 'content-type': 'text/html' } })
    expect(withShellHeaders(request('/missing.png'), origin).headers.get('cache-control')).toBeNull()
  })
})
