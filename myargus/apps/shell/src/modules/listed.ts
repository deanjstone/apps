import { load } from 'js-yaml'
import modulesSource from '../../../../edge/modules.yaml?raw'
import { appUrl } from '@/lib/links'
import type { ListedModule } from './types'

export const SHELL_HOST = new URL(appUrl('shell')).hostname

const FIELDS = ['host', 'id', 'path', 'label'] as const

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// The shell reads the registry's own file, not a copy, so a module line is the only place a
// module is declared. The edge engine (@myargus/edge) holds the full validation; this keeps to
// what the nav needs and refuses anything it cannot read, so a broken file fails a test or the
// build and never renders a half-empty nav.
export function parseModules(source: string, host: string): ListedModule[] {
  const document = load(source)
  if (!isRecord(document) || !Array.isArray(document.modules)) {
    throw new Error('modules.yaml must be a mapping with a modules list')
  }
  const entries = document.modules.map((entry: unknown, index): ListedModule => {
    if (!isRecord(entry)) throw new Error(`modules.yaml: modules[${index}] must be a mapping`)
    for (const field of FIELDS) {
      if (typeof entry[field] !== 'string' || entry[field] === '') {
        throw new Error(`modules.yaml: modules[${index}] needs a ${field}`)
      }
    }
    const { id, path, label, host: entryHost } = entry as Record<(typeof FIELDS)[number], string>
    if (!path.startsWith('/')) throw new Error(`modules.yaml: modules[${index}] path ${path} must start with /`)
    return { host: entryHost, id, path, label }
  })
  return entries.filter((entry) => entry.host === host)
}

export const LISTED_MODULES: ListedModule[] = parseModules(modulesSource, SHELL_HOST)
