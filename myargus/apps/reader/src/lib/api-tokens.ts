// Share-sheet save tokens. The plaintext exists on the device and in the
// iOS Shortcut; the database stores only the SHA-256 hex digest, so a stolen
// database dump cannot be replayed as a Shortcut.
//
// Format: `rdr_` + base64url(32 random bytes). 256 bits of entropy makes the
// digest lookup safe from guessing; `rdr_` is how the Worker tells a save token
// from a Supabase session JWT.

export const SAVE_TOKEN_PREFIX = 'rdr_'
const TOKEN_BYTES = 32

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function generateToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES))
  return `${SAVE_TOKEN_PREFIX}${base64Url(bytes)}`
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
