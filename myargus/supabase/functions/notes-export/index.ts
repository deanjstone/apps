import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { exportFilename, isAuthorizedExportToken, renderInventorySnapshot } from './snapshot.ts'

// Weekly inventory snapshot for the NOTES vault. An Edge
// Function cannot reach the vault's filesystem, so delivery is a pull: the
// Syncthing host runs scripts/notes-export-pull.sh on a timer, which GETs
// this function and writes the returned markdown into the synced vault.
//
// Platform JWT verification still applies (callers send the anon key as
// Authorization). The anon key is public, so the inventory itself is gated on
// the separate NOTES_EXPORT_TOKEN secret, and scoped to one user.

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'GET') return jsonError(405, 'Method not allowed')

  const expectedToken = Deno.env.get('NOTES_EXPORT_TOKEN')
  const userId = Deno.env.get('NOTES_EXPORT_USER_ID')
  if (!expectedToken || !userId) {
    return jsonError(500, 'Missing NOTES_EXPORT_TOKEN or NOTES_EXPORT_USER_ID')
  }

  if (!isAuthorizedExportToken(req.headers.get('x-notes-export-token'), expectedToken)) {
    return jsonError(401, 'Unauthorized')
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { db: { schema: 'stockade' } },
  )

  const [locations, categories, products, items] = await Promise.all([
    supabase.from('locations').select('id, name, parent_id').eq('user_id', userId),
    supabase.from('categories').select('id, name').eq('user_id', userId),
    supabase
      .from('products')
      .select('name, category_id, location_id, quantity, unit, min_quantity, expiry_date')
      .eq('user_id', userId),
    supabase
      .from('items')
      .select('name, category_id, location_id, serial_number, warranty_date')
      .eq('user_id', userId),
  ])

  const failed = [locations, categories, products, items].find(result => result.error)
  if (failed?.error) {
    console.error('Supabase query error:', failed.error)
    return jsonError(500, 'Query failed')
  }

  const generatedAt = new Date()
  const markdown = renderInventorySnapshot({
    generatedAt,
    locations: locations.data ?? [],
    categories: categories.data ?? [],
    products: products.data ?? [],
    items: items.data ?? [],
  })

  return new Response(markdown, {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="${exportFilename(generatedAt)}"`,
    },
  })
})
