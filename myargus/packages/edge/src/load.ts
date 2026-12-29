import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'js-yaml'
import type { RegistryInput } from './types'

export interface RegistryFiles {
  apps: string
  exposed: string
  modules: string
}

// js-yaml refuses a mapping with a duplicate key, so a repeated key is a parse error here, not a silent overwrite.
export const parseRegistry = (files: RegistryFiles): RegistryInput => ({
  apps: load(files.apps),
  exposed: load(files.exposed),
  modules: load(files.modules),
})

export const loadRegistry = (directory: string): RegistryInput =>
  parseRegistry({
    apps: readFileSync(join(directory, 'apps.yaml'), 'utf8'),
    exposed: readFileSync(join(directory, 'exposed.yaml'), 'utf8'),
    modules: readFileSync(join(directory, 'modules.yaml'), 'utf8'),
  })
