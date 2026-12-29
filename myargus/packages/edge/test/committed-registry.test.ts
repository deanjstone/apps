import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadRegistry, parseExternalTargets, plan } from '../src/index'
import { codes, keys } from './helpers'

const edgeDirectory = fileURLToPath(new URL('../../../edge', import.meta.url))
const externalTargets = parseExternalTargets(
  readFileSync(fileURLToPath(new URL('../../../packages/edge/external-targets.txt', import.meta.url)), 'utf8'),
).targets

// No registry-owned resources yet, only the deployed targets the committed live entries name, so
// plan() checks registry validation and target deployment without a recorded Cloudflare snapshot.
const deployedOnly = {
  capturedAt: '2026-11-21T00:00:00Z',
  deployed: { pages: ['myargus', 'stockade'], workers: ['argus-email', 'argus-watchtower-api', 'jobs-api', 'reader-api'] },
  dns: [],
  pagesDomains: [],
  workerDomains: [],
  workerRoutes: [],
  access: [],
  analytics: { windowDays: 30, hosts: {} },
}

describe('the registry committed in edge/', () => {
  const registry = loadRegistry(edgeDirectory)

  it('validates', () => {
    const result = plan(registry, deployedOnly, externalTargets)
    expect(codes(result)).toEqual([])
  })

  it('asks for resources only for its live entries, not for the planned ones', () => {
    const result = plan(registry, deployedOnly, externalTargets)
    expect(keys(result.creates)).toContain('dns:example.invalid')
    expect(keys(result.creates)).toContain('dns:ops.example.invalid')
    expect(keys(result.creates)).not.toContain('workerDomain:ops.example.invalid')
    const plannedKeys = keys(result.creates).filter((key) =>
      ['reader.example.invalid', '/memory', '/email', '/vault'].some((part) => key.includes(part)),
    )
    expect(plannedKeys).toEqual([])
  })
})
