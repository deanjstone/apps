import { beforeEach, describe, expect, it } from 'vitest'
import { clearAccessKeyCache } from './access.ts'
import { handle, type Env } from './index.ts'
import { AUDIENCE, NOW_SECONDS, TEAM_DOMAIN, createSigningKey, requestWith, signToken, type SigningKey } from './test-support/access-tokens.ts'

const HOST = 'https://sparky.example.invalid'
const DATASET = `${HOST}/seed/dataset.json`
const PATHS = [`${HOST}/`, DATASET, `${HOST}/assets/index.js`, `${HOST}/sw.js`, `${HOST}/manifest.webmanifest`]

let key: SigningKey
let assetCalls: number
let bucketKeys: string[]
let object: string | null

const env = (overrides: Partial<Env> = {}): Env => ({
  ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
  ACCESS_AUD: AUDIENCE,
  ASSETS: {
    fetch: async () => {
      assetCalls += 1
      return new Response('asset')
    },
  },
  DATA: {
    put: async () => undefined,
    get: async (name: string) => {
      bucketKeys.push(name)
      return object === null ? null : { body: new Response(object).body! }
    },
  },
  ...overrides,
})
const deps = () => ({ fetchKeys: async () => [key.publicJwk], now: () => NOW_SECONDS * 1000 })
const signedIn = async (url: string, init?: RequestInit) => requestWith(await signToken(key), url, init)

beforeEach(async () => {
  clearAccessKeyCache()
  key ??= await createSigningKey()
  assetCalls = 0
  bucketKeys = []
  object = '{"real":true}'
})

describe('without a valid Access token', () => {
  it.each(PATHS)('refuses %s and reads nothing', async (url) => {
    for (const token of [null, 'not.a.token']) {
      const response = await handle(requestWith(token, url), env(), deps())
      expect(response.status).toBe(401)
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
    expect(assetCalls).toBe(0)
    expect(bucketKeys).toEqual([])
  })

  it.each([
    ['missing', { ACCESS_TEAM_DOMAIN: undefined, ACCESS_AUD: undefined }],
    ['still placeholders', { ACCESS_TEAM_DOMAIN: '@@SPARKY_ACCESS_TEAM_DOMAIN@@', ACCESS_AUD: '@@SPARKY_ACCESS_AUD@@' }],
    ['a placeholder audience', { ACCESS_AUD: '@@SPARKY_ACCESS_AUD@@' }],
  ])('refuses everything with 503 when the config is %s', async (_label, config) => {
    for (const url of PATHS) {
      expect((await handle(await signedIn(url), env(config), deps())).status).toBe(503)
    }
    expect(assetCalls).toBe(0)
    expect(bucketKeys).toEqual([])
  })
})

describe('signed in', () => {
  it('serves assets', async () => {
    const response = await handle(await signedIn(`${HOST}/`), env(), deps())
    expect(await response.text()).toBe('asset')
  })

  it('serves the dataset from R2, private and never stored', async () => {
    const response = await handle(await signedIn(DATASET), env(), deps())
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('{"real":true}')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(bucketKeys).toEqual(['seed/dataset.json'])
    expect(assetCalls).toBe(0)
  })

  it('says the data is not loaded, and never falls back to an asset', async () => {
    object = null
    const response = await handle(await signedIn(DATASET), env(), deps())
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'data_not_loaded' })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(assetCalls).toBe(0)
  })

  it('answers 503 when the bucket fails', async () => {
    const failing = env({ DATA: { get: async () => Promise.reject(new Error('r2 down')), put: async () => undefined } })
    const response = await handle(await signedIn(DATASET), failing, deps())
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'data_unavailable' })
  })

  it('refuses writes', async () => {
    for (const url of [`${HOST}/`, DATASET]) {
      expect((await handle(await signedIn(url, { method: 'POST' }), env(), deps())).status).toBe(405)
    }
    expect(assetCalls).toBe(0)
    expect(bucketKeys).toEqual([])
  })
})
