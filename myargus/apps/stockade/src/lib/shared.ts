import { supabase } from './supabase'
import type { Location, Category } from './types'

export async function fetchLocations(): Promise<Location[]> {
  const { data } = await supabase
    .from('locations')
    .select('*')
    .order('name')
  return data ?? []
}

export async function fetchCategories(): Promise<Category[]> {
  const { data } = await supabase
    .from('categories')
    .select('*')
    .order('name')
  return data ?? []
}

export function categoriesFor(categories: Category[], filter: 'item' | 'product'): Category[] {
  return categories.filter(c => c.type === filter || c.type === 'both')
}

export interface LocationNode extends Location {
  depth: number
}

// Depth is returned as data rather than baked into `name` as leading spaces.
// The old shape forced callers to parse the indentation back out and then match
// the stripped name against the original list, which silently picked the wrong
// row whenever two locations shared a name.
function childrenByParent(locations: Location[]): Map<string | null, Location[]> {
  const children = new Map<string | null, Location[]>()
  for (const location of locations) {
    const siblings = children.get(location.parent_id) ?? []
    siblings.push(location)
    children.set(location.parent_id, siblings)
  }
  return children
}

// Rows already caught in a parent cycle have no top-level ancestor, so
// the first row of each cycle is listed as top level instead: the user can
// still see and repair them, and a cycle never hides data. Rows whose parent
// is missing from the list stay out.
export function buildLocationTree(locations: Location[]): LocationNode[] {
  const children = childrenByParent(locations)
  const byId = new Map(locations.map(l => [l.id, l]))
  const visited = new Set<string>()

  const flatten = (node: Location, depth: number): LocationNode[] => {
    if (visited.has(node.id)) return []
    visited.add(node.id)
    return [{ ...node, depth }, ...(children.get(node.id) ?? []).flatMap(child => flatten(child, depth + 1))]
  }

  const isInCycle = (location: Location): boolean => {
    const seen = new Set<string>()
    let current = location.parent_id ? byId.get(location.parent_id) : undefined
    while (current && !seen.has(current.id)) {
      if (current.id === location.id) return true
      seen.add(current.id)
      current = current.parent_id ? byId.get(current.parent_id) : undefined
    }
    return false
  }

  return locations.flatMap(location =>
    location.parent_id === null || (!visited.has(location.id) && isInCycle(location)) ? flatten(location, 0) : [],
  )
}

/** The location's id plus every descendant's: what can't become its parent. */
export function locationSubtreeIds(locations: Location[], id: string): Set<string> {
  const children = childrenByParent(locations)
  const subtree = new Set<string>()
  const pending = [id]
  while (pending.length) {
    const current = pending.pop()!
    if (subtree.has(current)) continue
    subtree.add(current)
    for (const child of children.get(current) ?? []) pending.push(child.id)
  }
  return subtree
}

// Non-breaking spaces, not plain ones: <option> collapses ordinary whitespace.
export function indentLabel(name: string, depth: number): string {
  return depth > 0 ? ' '.repeat(depth * 4) + '└ ' + name : name
}

/**
 * The signed-in user's id, or null. Every insert sends it as user_id: the
 * column is NOT NULL, and "owner only" checks it against auth.uid().
 */
export async function currentUserId(): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser()
  return user?.id ?? null
}

/** Throws on failure: the row is already saved by then, so callers report it rather than abort. */
export async function uploadPhoto(
  file: File,
  userId: string,
  entityType: 'item' | 'product',
  entityId: string,
): Promise<string> {
  if (!userId) throw new Error('Not signed in')
  const ext = file.name.split('.').pop() ?? 'jpg'
  const path = `${userId}/${entityType}s/${entityId}/${Date.now()}.${ext}`
  // Every call writes a fresh path (the timestamp), so nothing is overwritten and the bucket needs no UPDATE policy.
  const { error } = await supabase.storage.from('attachments').upload(path, file, { upsert: false })
  if (error) throw new Error(error.message)
  return path
}

export async function saveAttachment(
  entityType: 'item' | 'product',
  entityId: string,
  storagePath: string,
): Promise<void> {
  // An RPC, not .upsert(): the one-primary-per-entity index is partial, and PostgREST's onConflict
  // cannot carry the WHERE predicate Postgres needs to pick it (42P10). The function also
  // sets user_id from the JWT.
  const { error } = await supabase.rpc('set_primary_attachment', {
    p_entity_type: entityType,
    p_entity_id: entityId,
    p_storage_path: storagePath,
  })
  if (error) throw new Error(error.message)
}

export { getPrimaryAttachment } from './photo-batch'
