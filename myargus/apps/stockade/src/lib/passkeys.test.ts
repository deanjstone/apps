import { describe, expect, it } from 'vitest'
import { PASSKEYS_URL } from './passkeys'

describe('PASSKEYS_URL', () => {
  it('is the shell passkeys page, built from the links registry', () => {
    expect(PASSKEYS_URL).toBe('https://example.invalid/settings/passkeys')
  })
})
