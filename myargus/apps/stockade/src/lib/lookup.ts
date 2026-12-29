// Lookup product info from a barcode using OpenFoodFacts, falling back to UPCitemdb

export interface ProductLookupResult {
  name: string
  barcode: string
  unit?: string
  notes?: string
}

interface OpenFoodFactsResponse {
  status: number
  product?: {
    product_name?: string
    product_name_en?: string
    quantity?: string
    brands?: string
  }
}

interface UpcItemdbResponse {
  code: string
  items?: Array<{
    title?: string
    description?: string
  }>
}

// OpenFoodFacts API (free, no key, good food coverage)
async function lookupOpenFoodFacts(barcode: string): Promise<ProductLookupResult | null> {
  try {
    const response = await fetch(
      `https://world.openfoodfacts.org/api/v0/product/${barcode}.json`,
    )
    const data: OpenFoodFactsResponse = await response.json()

    if (data.status !== 1 || !data.product) {
      return null
    }

    const product = data.product
    const name = product.product_name_en || product.product_name

    if (!name) {
      return null
    }

    const result: ProductLookupResult = { name, barcode }

    if (product.quantity) {
      result.unit = product.quantity
    }

    if (product.brands) {
      result.notes = product.brands
    }

    return result
  } catch {
    return null
  }
}

// UPCitemdb API (free tier: 100 req/day, good general product coverage)
async function lookupUpcItemdb(barcode: string): Promise<ProductLookupResult | null> {
  try {
    const response = await fetch(
      `https://api.upcitemdb.com/prod/trial/lookup?upc=${barcode}`,
    )
    const data: UpcItemdbResponse = await response.json()

    if (data.code !== 'OK' || !data.items?.[0]) {
      return null
    }

    const item = data.items[0]
    const name = item.title

    if (!name) {
      return null
    }

    const result: ProductLookupResult = { name, barcode }

    if (item.description) {
      result.notes = item.description.slice(0, 200)
    }

    return result
  } catch {
    return null
  }
}

// Try OpenFoodFacts first, fall back to UPCitemdb
export async function lookupBarcode(barcode: string): Promise<ProductLookupResult | null> {
  const offResult = await lookupOpenFoodFacts(barcode)
  if (offResult) {
    return offResult
  }

  return lookupUpcItemdb(barcode)
}
