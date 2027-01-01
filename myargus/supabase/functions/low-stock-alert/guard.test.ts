// Run: node --test supabase/functions/low-stock-alert/guard.test.ts
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { escapeTelegramHtml, isAuthorizedCaller, telegramCode } from './guard.ts'

const SERVICE_KEY = 'service-role-secret'
const ANON_KEY = 'public-anon-key'

function unsignedJwt(payload: Record<string, unknown>): string {
  const encode = (value: Record<string, unknown>) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.platform-verified-signature`
}

const LEGACY_SERVICE_KEY = unsignedJwt({ role: 'service_role', exp: Math.floor(Date.now() / 1000) + 3600 })
const ANON_JWT = unsignedJwt({ role: 'anon', exp: Math.floor(Date.now() / 1000) + 3600 })
const USER_JWT = unsignedJwt({ role: 'authenticated', sub: 'user-1', exp: Math.floor(Date.now() / 1000) + 3600 })

void describe('isAuthorizedCaller', () => {
  void it('admits the service-role key as a bearer token', () => {
    assert.equal(isAuthorizedCaller(`Bearer ${SERVICE_KEY}`, SERVICE_KEY), true)
  })

  void it('admits the daily cron legacy service_role JWT when the function key differs', () => {
    assert.notEqual(LEGACY_SERVICE_KEY, 'sb_secret_new_service_key')
    assert.equal(isAuthorizedCaller(`Bearer ${LEGACY_SERVICE_KEY}`, 'sb_secret_new_service_key'), true)
  })

  void it('refuses a legacy anon JWT carrying the anon role', () => {
    assert.equal(isAuthorizedCaller(`Bearer ${ANON_JWT}`, 'sb_secret_new_service_key'), false)
  })

  void it('refuses a signed-in user JWT', () => {
    assert.equal(isAuthorizedCaller(`Bearer ${USER_JWT}`, 'sb_secret_new_service_key'), false)
  })

  void it('refuses a malformed JWT that claims the service role', () => {
    assert.equal(isAuthorizedCaller('Bearer a.b.c', 'sb_secret_new_service_key'), false)
    assert.equal(isAuthorizedCaller('Bearer .eyJyb2xlIjoic2VydmljZV9yb2xlIn0.', 'sb_secret_new_service_key'), false)
  })

  void it('refuses the public anon key, which the repo publishes', () => {
    assert.equal(isAuthorizedCaller(`Bearer ${ANON_KEY}`, SERVICE_KEY), false)
  })

  void it('refuses a request with no Authorization header', () => {
    assert.equal(isAuthorizedCaller(null, SERVICE_KEY), false)
  })

  void it('refuses a non-bearer scheme carrying the right key', () => {
    assert.equal(isAuthorizedCaller(`Basic ${SERVICE_KEY}`, SERVICE_KEY), false)
  })

  void it('refuses a key that differs only by a suffix', () => {
    assert.equal(isAuthorizedCaller(`Bearer ${SERVICE_KEY}x`, SERVICE_KEY), false)
  })

  void it('fails closed when the service-role key is unset', () => {
    assert.equal(isAuthorizedCaller('Bearer ', undefined), false)
    assert.equal(isAuthorizedCaller(`Bearer ${SERVICE_KEY}`, ''), false)
  })
})

void describe('escapeTelegramHtml', () => {
  void it('neutralises a link injected through a product name', () => {
    const escaped = escapeTelegramHtml('<a href="https://evil.example">Milk</a>')
    assert.equal(escaped, '&lt;a href="https://evil.example"&gt;Milk&lt;/a&gt;')
    assert.ok(!escaped.includes('<a '))
  })

  void it('escapes ampersands first, so existing entities are not double-read', () => {
    assert.equal(escapeTelegramHtml('Tea & &lt;biscuits&gt;'), 'Tea &amp; &amp;lt;biscuits&amp;gt;')
  })

  void it('leaves plain names unchanged', () => {
    assert.equal(escapeTelegramHtml('Rice 5kg'), 'Rice 5kg')
  })
})

void describe('telegramCode', () => {
  void it('wraps a bare URL in code, so Telegram does not link it', () => {
    assert.equal(telegramCode('Restock https://evil.example'), '<code>Restock https://evil.example</code>')
  })

  void it('cannot be closed early by a name that contains a closing tag', () => {
    assert.equal(telegramCode('x</code><a href="https://evil.example">y'), '<code>x&lt;/code&gt;&lt;a href="https://evil.example"&gt;y</code>')
  })
})
