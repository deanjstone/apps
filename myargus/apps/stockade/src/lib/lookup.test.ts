import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lookupBarcode } from './lookup'

// Characterization tests: pin how a scanned barcode becomes a product
// name, OpenFoodFacts first and UPCitemdb as the fallback.

const OFF_URL = 'https://world.openfoodfacts.org/api/v0/product/9300633603236.json'
const UPC_URL = 'https://api.upcitemdb.com/prod/trial/lookup?upc=9300633603236'

const fetchMock = vi.fn()

function respondWith(byUrl: Record<string, unknown>) {
  fetchMock.mockImplementation(async (url: string) => {
    if (!(url in byUrl)) throw new Error(`unexpected fetch ${url}`)
    const body = byUrl[url]
    if (body instanceof Error) throw body
    return { json: async () => body }
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('lookupBarcode via OpenFoodFacts', () => {
  it('prefers the English name and maps quantity to unit and brands to notes', async () => {
    respondWith({
      [OFF_URL]: {
        status: 1,
        product: { product_name: 'Lait', product_name_en: 'Milk', quantity: '2 L', brands: 'Dairy Farmers' },
      },
    })

    expect(await lookupBarcode('9300633603236')).toEqual({
      name: 'Milk',
      barcode: '9300633603236',
      unit: '2 L',
      notes: 'Dairy Farmers',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to product_name and leaves unit and notes off when absent', async () => {
    respondWith({ [OFF_URL]: { status: 1, product: { product_name: 'Lait' } } })

    expect(await lookupBarcode('9300633603236')).toEqual({ name: 'Lait', barcode: '9300633603236' })
  })

  it.each([
    ['status 0', { status: 0 }],
    ['no product', { status: 1 }],
    ['a product with no name', { status: 1, product: { quantity: '2 L' } }],
  ])('moves on to UPCitemdb on %s', async (_label, offBody) => {
    respondWith({
      [OFF_URL]: offBody,
      [UPC_URL]: { code: 'OK', items: [{ title: 'Full Cream Milk' }] },
    })

    expect(await lookupBarcode('9300633603236')).toEqual({ name: 'Full Cream Milk', barcode: '9300633603236' })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([OFF_URL, UPC_URL])
  })

  it('moves on to UPCitemdb when the OpenFoodFacts request throws', async () => {
    respondWith({
      [OFF_URL]: new TypeError('Failed to fetch'),
      [UPC_URL]: { code: 'OK', items: [{ title: 'Full Cream Milk' }] },
    })

    expect(await lookupBarcode('9300633603236')).toEqual({ name: 'Full Cream Milk', barcode: '9300633603236' })
  })
})

describe('lookupBarcode via UPCitemdb', () => {
  const offMiss = { status: 0 }

  it('keeps the first 200 characters of the description as notes, and never sets a unit', async () => {
    const description = 'x'.repeat(250)
    respondWith({
      [OFF_URL]: offMiss,
      [UPC_URL]: { code: 'OK', items: [{ title: 'Full Cream Milk', description }, { title: 'Second' }] },
    })

    expect(await lookupBarcode('9300633603236')).toEqual({
      name: 'Full Cream Milk',
      barcode: '9300633603236',
      notes: 'x'.repeat(200),
    })
  })

  it.each([
    ['a non-OK code', { code: 'INVALID_UPC', items: [{ title: 'Milk' }] }],
    ['no items', { code: 'OK', items: [] }],
    ['an item with no title', { code: 'OK', items: [{ description: 'Milk' }] }],
    ['a thrown request', new TypeError('Failed to fetch')],
  ])('returns null on %s', async (_label, upcBody) => {
    respondWith({ [OFF_URL]: offMiss, [UPC_URL]: upcBody })

    expect(await lookupBarcode('9300633603236')).toBeNull()
  })

  it('parses the JSON body whatever the HTTP status, so a 429 body with code OK still counts', async () => {
    fetchMock.mockImplementation(async (url: string) => ({
      ok: false,
      status: 429,
      json: async () => (url === OFF_URL ? offMiss : { code: 'OK', items: [{ title: 'Milk' }] }),
    }))

    expect(await lookupBarcode('9300633603236')).toEqual({ name: 'Milk', barcode: '9300633603236' })
  })
})
