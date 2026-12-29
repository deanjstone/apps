import { decode, verify, verifyWithJwks } from 'hono/jwt'

const BEARER_PREFIX = 'Bearer '
const JWKS_CACHE_SECONDS = 600

export type AuthConfig = {
  jwtSecret?: string
  jwksUri?: string
}

// Supabase signs user tokens with either the legacy shared HS256 secret or an
// asymmetric ES256 key published at the project's JWKS endpoint. Both paths use
// Web Crypto (hono/jwt), pin the algorithm so alg=none and algorithm-confusion
// tokens are rejected, compare signatures in constant time, and enforce `exp`.
//
// The subject is returned for routes that write on the caller's behalf: the
// reader's server-side save trusts `sub` instead of taking a user id from the body.
export async function verifySupabaseJwtSubject(
  authorization: string | undefined,
  config: AuthConfig,
): Promise<string | null> {
  if (!authorization?.startsWith(BEARER_PREFIX)) return null
  const token = authorization.slice(BEARER_PREFIX.length).trim()
  if (!token) return null

  try {
    const { alg } = decode(token).header
    const payload = await verifyForAlgorithm(token, alg, config)
    if (typeof payload?.exp !== 'number') return null
    return typeof payload.sub === 'string' && payload.sub ? payload.sub : null
  } catch {
    return null
  }
}

async function verifyForAlgorithm(token: string, alg: string, { jwtSecret, jwksUri }: AuthConfig) {
  if (alg === 'HS256' && jwtSecret) return verify(token, jwtSecret, 'HS256')
  if (alg === 'ES256' && jwksUri) {
    return verifyWithJwks(token, { jwks_uri: jwksUri, allowedAlgorithms: ['ES256'] }, { cf: { cacheTtl: JWKS_CACHE_SECONDS } })
  }
  return undefined
}
