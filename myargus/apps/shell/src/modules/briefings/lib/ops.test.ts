import { describe, expect, it } from 'vitest'
import { safeHref } from './ops'

describe('safeHref', () => {
  it('passes http and https URLs', () => {
    expect(safeHref('https://github.com/example-owner/private-repo/pull/1')).toBe('https://github.com/example-owner/private-repo/pull/1')
    expect(safeHref('http://localhost:3000/x')).toBe('http://localhost:3000/x')
  })

  it('refuses everything else', () => {
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref('data:text/html,<script>1</script>')).toBeNull()
    expect(safeHref('/relative')).toBeNull()
    expect(safeHref(null)).toBeNull()
    expect(safeHref('')).toBeNull()
  })
})
