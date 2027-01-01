// Pure helpers for the low-stock-alert Edge Function, kept free of Deno APIs so
// guard.test.ts can run them under Node's test runner.

const BEARER_PREFIX = 'Bearer '

function tokensMatch(providedToken: string, expectedToken: string): boolean {
  const provided = new TextEncoder().encode(providedToken)
  const expected = new TextEncoder().encode(expectedToken)
  let mismatch = provided.length ^ expected.length
  for (let index = 0; index < expected.length; index++) {
    mismatch |= (provided[index] ?? 0) ^ expected[index]
  }
  return mismatch === 0
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.')
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) return null
  const payloadPart = parts[1]
  if (!payloadPart) return null
  try {
    const base64 = payloadPart.replaceAll('-', '+').replaceAll('_', '/')
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const payload: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null
    return payload as Record<string, unknown>
  } catch {
    return null
  }
}

// The caller must present the project's service-role key as a bearer token. The
// public anon key is refused: it is printed in the repo and reaches every browser.
// An exact match with the function's own key is compared in constant time, and an
// unset key admits nobody. Otherwise a token is accepted only when its payload says
// `role: service_role`; the platform's verify_jwt validates the signature first. The
// daily cron sends the legacy service_role JWT stored in Supabase Vault, which is a
// different string from SUPABASE_SERVICE_ROLE_KEY on projects using new API keys.
export function isAuthorizedCaller(authorization: string | null, serviceRoleKey: string | undefined): boolean {
  if (!serviceRoleKey || authorization === null || !authorization.startsWith(BEARER_PREFIX)) return false
  const token = authorization.slice(BEARER_PREFIX.length).trim()
  if (tokensMatch(token, serviceRoleKey)) return true
  return decodeJwtPayload(token)?.role === 'service_role'
}

// Telegram's HTML parse mode reads <, > and & as markup. Product names and units are
// user input, so every one is escaped before it is placed in the message.
export function escapeTelegramHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// Wraps user text in <code>, where Telegram does not turn a bare URL into a link. The
// escape keeps a name that contains "</code>" inside the element.
export function telegramCode(text: string): string {
  return `<code>${escapeTelegramHtml(text)}</code>`
}
