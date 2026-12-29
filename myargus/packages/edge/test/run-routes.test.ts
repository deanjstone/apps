import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { findConfigs, runRoutes } from '../src/run-routes'
import { registryYaml } from './helpers'

// A scratch repo: the registry in edge/, and whatever configs a case writes.
const scratch = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), 'edge-routes-'))
  const yaml = registryYaml()
  const all: Record<string, string> = { 'edge/apps.yaml': yaml.apps, 'edge/exposed.yaml': yaml.exposed, 'edge/modules.yaml': yaml.modules, ...files }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const WORKER = ['name = "reader-api"', '[[routes]]', 'pattern = "api.example.invalid/reader/*"', 'zone_name = "example.invalid"'].join('\n')

describe('finding the configs of a repo', () => {
  it('takes the root config and the first level of apps, packages and workers, and no deeper', () => {
    const root = scratch({
      'wrangler.toml': 'name = "root"',
      'workers/a/wrangler.jsonc': '{}',
      'apps/b/wrangler.json': '{}',
      'packages/c/wrangler.toml': 'name = "c"',
      'apps/b/deep/wrangler.toml': 'name = "deep"',
      'apps/b/node_modules/x/wrangler.toml': 'name = "dep"',
    })
    expect(findConfigs(root).map((config) => config.path)).toEqual(['apps/b/wrangler.json', 'packages/c/wrangler.toml', 'workers/a/wrangler.jsonc', 'wrangler.toml'])
  })
})

describe('the routes command', () => {
  it('exits 0 and counts what it read when no config carries a route', () => {
    const root = scratch({ 'wrangler.toml': 'name = "myargus"' })
    const result = runRoutes(['--root', root], root)
    expect(result).toMatchObject({ exitCode: 0, stderr: '' })
    expect(result.stdout).toBe('routes: ok (1 configs, 0 routes, 0 legacy)\n')
  })

  it('exits 1 and prints one line per finding for a route the registry owns', () => {
    const root = scratch({ 'workers/reader-api/wrangler.toml': WORKER })
    const result = runRoutes(['--root', root], root)
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain('workers/reader-api/wrangler.toml: [route-in-config]')
    expect(result.stdout).toContain('routes: 1 finding\n')
  })

  it('passes the same route once the legacy file lists it', () => {
    const root = scratch({ 'workers/reader-api/wrangler.toml': WORKER, 'packages/edge/legacy-routes.txt': 'workers/reader-api/wrangler.toml api.example.invalid/reader/*\n' })
    expect(runRoutes(['--root', root], root)).toMatchObject({ exitCode: 0 })
  })

  it('reports a malformed legacy line', () => {
    const root = scratch({ 'packages/edge/legacy-routes.txt': 'nonsense\n' })
    const result = runRoutes(['--root', root], root)
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain('[legacy-route-bad-line]')
  })

  it('exits 2 for an unknown option and for an unreadable registry', () => {
    const root = scratch({})
    expect(runRoutes(['--nope', 'x'], root).exitCode).toBe(2)
    expect(runRoutes(['--root', root, '--registry', join(root, 'missing')], root).exitCode).toBe(2)
  })
})

describe('the app configs committed in this repo', () => {
  const repo = fileURLToPath(new URL('../../../', import.meta.url))

  it('carry no route the registry does not allow (ADR-012, decision 6)', () => {
    const result = runRoutes(['--root', repo], repo)
    expect(result.stdout, 'the shared route check failed; run `pnpm --filter @myargus/edge routes`').toMatch(/^routes: ok/)
    expect(result.exitCode).toBe(0)
  })
})
