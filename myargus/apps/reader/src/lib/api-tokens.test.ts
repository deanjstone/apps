import { describe, expect, it } from 'vitest'
import { generateToken, hashToken, SAVE_TOKEN_PREFIX } from './api-tokens'

describe('generateToken', () => {
  it('mints a prefixed, URL-safe token with 256 bits of entropy', () => {
    const token = generateToken()
    expect(token.startsWith(SAVE_TOKEN_PREFIX)).toBe(true)
    expect(token.slice(SAVE_TOKEN_PREFIX.length)).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('mints a different token every time', () => {
    const tokens = new Set(Array.from({ length: 20 }, () => generateToken()))
    expect(tokens.size).toBe(20)
  })
})

describe('hashToken', () => {
  it('returns the SHA-256 hex digest the Worker looks up', async () => {
    // SHA-256("hello"), a published vector, so the two implementations must agree.
    expect(await hashToken('hello')).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824') // sha256
  })

  it('hashes different tokens differently', async () => {
    expect(await hashToken('rdr_a')).not.toBe(await hashToken('rdr_b'))
  })
})
