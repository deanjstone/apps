// Quick links for the shell Home page. The `shell.quick_links` table is
// the source of truth across devices; localStorage is the last-known cache and
// the first-load merge source, so links saved before sync existed are pushed
// up without duplicates.

export const QUICK_LINKS_KEY = 'myargus:quick-links'
export const QUICK_LINK_REMOVALS_KEY = 'myargus:quick-links-removals'

export interface QuickLink {
  id: string
  label: string
  href: string
}

interface QuickLinkRow {
  id: string
  label: string
  href: string
}

export type QuickLinksErrorKind = 'unavailable' | 'failed'

export interface QuickLinksError {
  /** `unavailable`: the `shell` schema or its table is not exposed yet. */
  kind: QuickLinksErrorKind
  message: string
}

export type QuickLinksResult<T> = { ok: true; data: T } | { ok: false; error: QuickLinksError }

interface QuickLinksResponse {
  data: unknown
  error: { code?: string; message: string } | null
}

interface QuickLinksListBuilder extends PromiseLike<QuickLinksResponse> {
  order(column: string, options?: { ascending?: boolean }): PromiseLike<QuickLinksResponse>
}

interface QuickLinksDeleteBuilder extends PromiseLike<QuickLinksResponse> {
  eq(column: string, value: string): PromiseLike<QuickLinksResponse>
}

interface QuickLinksTableBuilder {
  select(columns: string): QuickLinksListBuilder
  upsert(
    rows: readonly Record<string, string>[],
    options: { onConflict: string; ignoreDuplicates: boolean },
  ): PromiseLike<QuickLinksResponse>
  delete(): QuickLinksDeleteBuilder
}

/** The slice of the Supabase client the sync uses; structural so tests can stand in. */
export interface QuickLinksClient {
  schema(name: string): { from(table: string): QuickLinksTableBuilder }
}

export type QuickLinksStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export interface SyncQuickLinksOptions {
  storage?: QuickLinksStorage
  online?: boolean
}

export interface SyncQuickLinksResult {
  links: QuickLink[]
  synced: boolean
  error?: QuickLinksError
}

function storageOf(storage?: QuickLinksStorage): QuickLinksStorage {
  return storage ?? localStorage
}

function isQuickLink(value: unknown): value is QuickLink {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.label === 'string' &&
    typeof candidate.href === 'string'
  )
}

/** Keeps the first link for each trimmed href and drops blank labels or hrefs. */
export function dedupeQuickLinks(links: readonly QuickLink[]): QuickLink[] {
  const seen = new Set<string>()
  const result: QuickLink[] = []
  for (const link of links) {
    const href = link.href.trim()
    const label = link.label.trim()
    if (!label || !href || seen.has(href)) continue
    seen.add(href)
    result.push({ id: link.id, label, href })
  }
  return result
}

/** Stored links first, then local links whose href is not already stored. */
export function mergeQuickLinks(server: readonly QuickLink[], local: readonly QuickLink[]): QuickLink[] {
  return dedupeQuickLinks([...server, ...local])
}

export function readLocalQuickLinks(storage?: QuickLinksStorage): QuickLink[] {
  try {
    const raw = storageOf(storage).getItem(QUICK_LINKS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return dedupeQuickLinks(parsed.filter(isQuickLink))
  } catch {
    return []
  }
}

export function writeLocalQuickLinks(links: readonly QuickLink[], storage?: QuickLinksStorage): void {
  storageOf(storage).setItem(QUICK_LINKS_KEY, JSON.stringify(links))
}

export function readPendingRemovals(storage?: QuickLinksStorage): string[] {
  try {
    const raw = storageOf(storage).getItem(QUICK_LINK_REMOVALS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return [...new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0))]
  } catch {
    return []
  }
}

export function writePendingRemovals(ids: readonly string[], storage?: QuickLinksStorage): void {
  storageOf(storage).setItem(QUICK_LINK_REMOVALS_KEY, JSON.stringify(ids))
}

export function addPendingRemoval(id: string, storage?: QuickLinksStorage): void {
  const pending = readPendingRemovals(storage)
  if (!pending.includes(id)) writePendingRemovals([...pending, id], storage)
}

export function classifyQuickLinksError(error: { code?: string; message: string }): QuickLinksError {
  const unavailable =
    error.code === 'PGRST106' ||
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    /invalid schema|schema must be one of|could not find the table|relation .* does not exist/i.test(error.message)
  return { kind: unavailable ? 'unavailable' : 'failed', message: error.message }
}

export async function listQuickLinks(client: QuickLinksClient): Promise<QuickLinksResult<QuickLink[]>> {
  const { data, error } = await client
    .schema('shell')
    .from('quick_links')
    .select('id, label, href')
    .order('created_at', { ascending: true })
  if (error) return { ok: false, error: classifyQuickLinksError(error) }
  const rows = ((data ?? []) as QuickLinkRow[]).map((row) => ({ id: row.id, label: row.label, href: row.href }))
  return { ok: true, data: dedupeQuickLinks(rows) }
}

export async function upsertQuickLinks(
  client: QuickLinksClient,
  userId: string,
  links: readonly QuickLink[],
): Promise<QuickLinksResult<null>> {
  if (links.length === 0) return { ok: true, data: null }
  const rows = links.map(({ id, label, href }) => ({ id, user_id: userId, label, href }))
  const { error } = await client
    .schema('shell')
    .from('quick_links')
    .upsert(rows, { onConflict: 'user_id,href', ignoreDuplicates: true })
  if (error) return { ok: false, error: classifyQuickLinksError(error) }
  return { ok: true, data: null }
}

export async function deleteQuickLink(client: QuickLinksClient, id: string): Promise<QuickLinksResult<null>> {
  const { error } = await client.schema('shell').from('quick_links').delete().eq('id', id)
  if (error) return { ok: false, error: classifyQuickLinksError(error) }
  return { ok: true, data: null }
}

export async function syncQuickLinks(
  client: QuickLinksClient,
  userId: string,
  options: SyncQuickLinksOptions = {},
): Promise<SyncQuickLinksResult> {
  const storage = storageOf(options.storage)
  const local = readLocalQuickLinks(storage)
  const online = options.online ?? (typeof navigator === 'undefined' ? true : navigator.onLine)
  if (!online) return { links: local, synced: false }

  const pendingRemovals = readPendingRemovals(storage)
  const stillPending: string[] = []
  let removalError: QuickLinksError | undefined
  for (const id of pendingRemovals) {
    const result = await deleteQuickLink(client, id)
    if (result.ok) continue
    stillPending.push(id)
    removalError ??= result.error
  }
  if (removalError) {
    writePendingRemovals(stillPending, storage)
    return { links: local, synced: false, error: removalError }
  }
  if (pendingRemovals.length > 0) writePendingRemovals([], storage)

  const listed = await listQuickLinks(client)
  if (!listed.ok) return { links: local, synced: false, error: listed.error }

  const server = listed.data
  const merged = mergeQuickLinks(server, local)
  const serverHrefs = new Set(server.map((link) => link.href))
  const toPush = merged.filter((link) => !serverHrefs.has(link.href))

  let pushError: QuickLinksError | undefined
  if (toPush.length > 0) {
    const pushed = await upsertQuickLinks(client, userId, toPush)
    if (!pushed.ok) pushError = pushed.error
  }

  writeLocalQuickLinks(merged, storage)
  if (pushError) return { links: merged, synced: false, error: pushError }
  return { links: merged, synced: true }
}
