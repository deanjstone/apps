import { readRegistry } from './registry'
import type { RegistryInput, ValidationError } from './types'

// The exposure list: everything the registry declares as not owner-gated, which is exactly the
// content of exposed.yaml (a public or app-auth host, an Access bypass), each with its written
// reason. A PR that touches edge/ prints how this list changes, so a widening is read, not found.

export interface ExposureItem {
  // `host <name>` or `bypass <host><path>`; the identity two lists are compared by.
  key: string
  // Everything else about the entry, as one line.
  summary: string
}

export interface ExposureChange {
  key: string
  from: string
  to: string
}

export interface ExposureDiff {
  added: ExposureItem[]
  removed: ExposureItem[]
  changed: ExposureChange[]
}

export interface ExposureRead {
  items: ExposureItem[]
  errors: ValidationError[]
}

const byKey = (left: { key: string }, right: { key: string }): number => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0)

export const exposureList = (input: RegistryInput): ExposureRead => {
  const { registry, errors } = readRegistry(input)
  if (registry === undefined) return { items: [], errors }
  const hosts = registry.exposures.map(
    (entry): ExposureItem => ({
      key: `host ${entry.host}`,
      summary: `${entry.audience}${entry.signup === undefined ? '' : `, signup: ${entry.signup}`}: ${entry.reason}`,
    }),
  )
  const bypasses = registry.bypasses.map(
    (entry): ExposureItem => ({ key: `bypass ${entry.host}${entry.path}`, summary: `verified by ${entry.verify}: ${entry.reason}` }),
  )
  return { items: [...hosts, ...bypasses].sort(byKey), errors }
}

export const diffExposure = (base: ExposureItem[], head: ExposureItem[]): ExposureDiff => {
  const baseByKey = new Map(base.map((item) => [item.key, item]))
  const headByKey = new Map(head.map((item) => [item.key, item]))
  const changed: ExposureChange[] = []
  for (const item of head) {
    const before = baseByKey.get(item.key)
    if (before !== undefined && before.summary !== item.summary) changed.push({ key: item.key, from: before.summary, to: item.summary })
  }
  return {
    added: head.filter((item) => !baseByKey.has(item.key)).sort(byKey),
    removed: base.filter((item) => !headByKey.has(item.key)).sort(byKey),
    changed: changed.sort(byKey),
  }
}

export const exposureUnchanged = (diff: ExposureDiff): boolean => diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0
