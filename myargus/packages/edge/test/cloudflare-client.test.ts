import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createReadOnlyClient } from '../src/cloudflare'
import { ACCOUNT_ID, TOKEN, ZONE_ID, fakeFetch, recordedWorld } from './cloudflare-fake'

const clientOver = (router = recordedWorld()) => {
  const stub = fakeFetch(router)
  return { client: createReadOnlyClient({ token: TOKEN, fetch: stub.fetch }), calls: stub.calls }
}

describe('the read-only Cloudflare client', () => {
  it('has no method that changes anything: only list and graphql', () => {
    const { client } = clientOver()

    expect(Object.keys(client).sort()).toEqual(['graphql', 'list'])
  })

  it('sends the token as a bearer header on every call', async () => {
    const { client, calls } = clientOver()

    await client.list(`/zones/${ZONE_ID}/workers/routes`)

    expect(calls.map((call) => call.authorization)).toEqual([`Bearer ${TOKEN}`])
  })

  it('follows result_info pages and joins them in order', async () => {
    const { client, calls } = clientOver()

    const rows = (await client.list(`/zones/${ZONE_ID}/dns_records`)) as { name: string }[]

    expect(rows.map((row) => row.name)).toEqual(['example.invalid', 'reader.example.invalid', 'api.example.invalid', 'mail.example.invalid'])
    expect(calls.map((call) => call.search.get('page'))).toEqual([null, '2'])
  })

  it('makes only GET requests to list, and one POST to /graphql for a query', async () => {
    const { client, calls } = clientOver()

    await client.list(`/accounts/${ACCOUNT_ID}/pages/projects`)
    await client.graphql('query { viewer { zones { zoneTag } } }', {})

    expect(calls.map((call) => `${call.method} ${call.pathname}`)).toEqual([
      `GET /client/v4/accounts/${ACCOUNT_ID}/pages/projects`,
      'POST /client/v4/graphql',
    ])
  })

  it('refuses a GraphQL mutation before any request is made', async () => {
    const { client, calls } = clientOver()

    await expect(client.graphql('mutation { anything }', {})).rejects.toThrow(/only reads/)
    expect(calls).toEqual([])
  })

  it('names the path, the status and Cloudflare\'s message on a failure, and never the token', async () => {
    const { client } = clientOver(() => ({ status: 403, body: { success: false, errors: [{ code: 9109, message: 'Valid user-level authentication not found' }] } }))

    const failure = await client.list(`/zones/${ZONE_ID}/dns_records`).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(Error)
    const message = (failure as Error).message
    expect(message).toContain(`/zones/${ZONE_ID}/dns_records`)
    expect(message).toContain('403')
    expect(message).toContain('Valid user-level authentication not found')
    expect(message).not.toContain(TOKEN)
  })

  it('treats success: false on a 200 as a failure', async () => {
    const { client } = clientOver(() => ({ success: false, errors: [{ code: 1, message: 'refused' }], result: [] }))

    await expect(client.list('/zones')).rejects.toThrow(/refused/)
  })

  it('contains no write verb anywhere in the reader modules', () => {
    for (const file of ['../src/cloudflare.ts', '../src/reader.ts']) {
      const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8')
      expect(source, file).not.toMatch(/\b(PUT|PATCH|DELETE)\b/)
      expect(source, file).not.toMatch(/method:\s*['"](?!GET|POST)/)
    }
  })
})
