import { supabase } from './supabase'
import type { EntityType } from './types'

// Every list row asks for its own photo. Ids asked for in the same tick share one query and one
// signing request per chunk; the chunk size keeps the `in` filter inside a URL.
const CHUNK = 100

// Keyed by storage path, never by entity: an upload writes a new path, so a replaced photo shows
// at once. Reusing the URL lets the browser reuse the download; it is signed for an hour.
const REUSE_MS = 50 * 60_000
const signed = new Map<string, { url: string; expiresAt: number }>()

interface Waiting {
  promise: Promise<string | null>
  resolve: (url: string | null) => void
  reject: (reason: unknown) => void
}

const batches = new Map<EntityType, Map<string, Waiting>>()

async function signPaths(paths: string[]): Promise<Map<string, string>> {
  const now = Date.now()
  const urls = new Map<string, string>()
  const unsigned: string[] = []
  for (const path of paths) {
    const known = signed.get(path)
    if (known && known.expiresAt > now) urls.set(path, known.url)
    else unsigned.push(path)
  }
  if (!unsigned.length) return urls

  const { data } = await supabase.storage.from('attachments').createSignedUrls(unsigned, 3600)
  for (const { path, signedUrl } of data ?? []) {
    if (!path || !signedUrl) continue
    signed.set(path, { url: signedUrl, expiresAt: now + REUSE_MS })
    urls.set(path, signedUrl)
  }
  return urls
}

async function loadChunk(entityType: EntityType, entityIds: string[]) {
  const { data } = await supabase
    .from('attachments')
    .select('entity_id, storage_path')
    .eq('entity_type', entityType)
    .eq('is_primary', true)
    .in('entity_id', entityIds)
  const rows = data ?? []
  const urls = await signPaths(rows.map(row => row.storage_path))
  return new Map(rows.map(row => [row.entity_id, urls.get(row.storage_path) ?? null]))
}

function flush(entityType: EntityType) {
  const batch = batches.get(entityType)!
  batches.delete(entityType)
  const entityIds = [...batch.keys()]
  for (let start = 0; start < entityIds.length; start += CHUNK) {
    const chunk = entityIds.slice(start, start + CHUNK)
    loadChunk(entityType, chunk).then(
      urls => chunk.forEach(id => batch.get(id)!.resolve(urls.get(id) ?? null)),
      (reason: unknown) => chunk.forEach(id => batch.get(id)!.reject(reason)),
    )
  }
}

export function getPrimaryAttachment(entityType: EntityType, entityId: string): Promise<string | null> {
  let batch = batches.get(entityType)
  if (!batch) {
    batch = new Map()
    batches.set(entityType, batch)
    queueMicrotask(() => flush(entityType))
  }
  let waiting = batch.get(entityId)
  if (!waiting) {
    let resolve!: Waiting['resolve']
    let reject!: Waiting['reject']
    const promise = new Promise<string | null>((res, rej) => {
      resolve = res
      reject = rej
    })
    waiting = { promise, resolve, reject }
    batch.set(entityId, waiting)
  }
  return waiting.promise
}
