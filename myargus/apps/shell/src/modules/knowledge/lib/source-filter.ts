// Source filter for SearchView. The filter is stored as the
// set of *excluded* sources, so a source that appears later (a new importer, or
// memory once agent-memory is configured) is shown by default.

export function isSourceIncluded(source: string, excluded: ReadonlySet<string>): boolean {
  return !excluded.has(source)
}

export function filterBySource<T extends { source: string }>(items: T[], excluded: ReadonlySet<string>): T[] {
  if (excluded.size === 0) return items
  return items.filter(item => !excluded.has(item.source))
}

export function toggleSource(excluded: ReadonlySet<string>, source: string): Set<string> {
  const next = new Set(excluded)
  if (next.has(source)) next.delete(source)
  else next.add(source)
  return next
}

// Unique sources, alphabetical, with memory last so the chat sources group together.
export function listSources(items: Array<{ source: string }>, extra: string[] = []): string[] {
  const unique = new Set([...items.map(item => item.source), ...extra])
  return [...unique].sort((a, b) => {
    if (a === 'memory') return 1
    if (b === 'memory') return -1
    return a.localeCompare(b)
  })
}
