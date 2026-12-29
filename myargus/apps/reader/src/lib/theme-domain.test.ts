import { describe, expect, it } from 'vitest'
import { themeCookieDomain } from './theme-domain'

describe('themeCookieDomain', () => {
  it.each(['example.invalid', 'stockade.example.invalid', 'EXAMPLE.INVALID'])('shares the choice across the parent domain from %s', (hostname) => {
    expect(themeCookieDomain(hostname)).toBe('.example.invalid')
  })

  it.each(['localhost', 'project.pages.dev', 'abc123.project.pages.dev', 'notexample.invalid', 'example.invalid.evil.example'])(
    'stays host-only on %s',
    (hostname) => {
      expect(themeCookieDomain(hostname)).toBeUndefined()
    },
  )
})
