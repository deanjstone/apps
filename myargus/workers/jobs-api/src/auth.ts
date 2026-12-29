import { decode, verify, verifyWithJwks } from 'hono/jwt'

const BEARER_PREFIX = 'Bearer '
const JWKS_CACHE_SECONDS = 600

export type AuthEnv = {
  SUPABASE_JWT_SECRET?: string
  SUPABASE_URL?: string
  /** Comma-separated Supabase user ids allowed to read. Nobody is allowed while it is unset. */
  ALLOWED_USER_IDS?: string
}

// The one place the Worker decides who the caller is. Swapping the identity
// provider means replacing this function;
// nothing else in the Worker knows about Supabase.
export function verifyCaller(authorization: string | undefined, env: AuthEnv): Promise<boolean> {
  const allowedUserIds = (env.ALLOWED_USER_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean)
  return verifySupabaseJwt(authorization, allowedUserIds, {
    jwtSecret: env.SUPABASE_JWT_SECRET,
    jwksUri: env.SUPABASE_URL ? `${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json` : undefined,
  })
}

type AuthConfig = {
  jwtSecret?: string
  jwksUri?: string
}

// Same check as workers/reader-api/src/auth.ts. Supabase signs user tokens with
// either the legacy shared HS256 secret or an asymmetric ES256 key published at the
// project's JWKS endpoint. Both paths use Web Crypto (hono/jwt), pin the algorithm so
// alg=none and algorithm-confusion tokens are rejected, and enforce `exp`.
// The public anon key is a validly signed JWT too, so a signature and `exp` are not enough.
async function verifySupabaseJwt(authorization: string | undefined, allowedUserIds: string[], config: AuthConfig): Promise<boolean> {
  if (!authorization?.startsWith(BEARER_PREFIX)) return false
  const token = authorization.slice(BEARER_PREFIX.length).trim()
  if (!token) return false

  try {
    const { alg } = decode(token).header
    const payload = await verifyForAlgorithm(token, alg, config)
    return (
      typeof payload?.exp === 'number' &&
      payload.role === 'authenticated' &&
      typeof payload.sub === 'string' &&
      allowedUserIds.includes(payload.sub)
    )
  } catch {
    return false
  }
}

async function verifyForAlgorithm(token: string, alg: string, { jwtSecret, jwksUri }: AuthConfig) {
  if (alg === 'HS256' && jwtSecret) return verify(token, jwtSecret, 'HS256')
  if (alg === 'ES256' && jwksUri) {
    return verifyWithJwks(token, { jwks_uri: jwksUri, allowedAlgorithms: ['ES256'] }, { cf: { cacheTtl: JWKS_CACHE_SECONDS } })
  }
  return undefined
}
