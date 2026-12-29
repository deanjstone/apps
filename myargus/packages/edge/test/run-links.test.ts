import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runLinks } from '../src/run-links'
import { registryYaml } from './helpers'

const scratch = (apps?: string): string => {
  const root = mkdtempSync(join(tmpdir(), 'edge-links-'))
  const yaml = registryYaml()
  mkdirSync(join(root, 'edge'))
  mkdirSync(join(root, 'packages/edge/generated'), { recursive: true })
  writeFileSync(join(root, 'edge/apps.yaml'), apps ?? yaml.apps)
  writeFileSync(join(root, 'edge/exposed.yaml'), yaml.exposed)
  writeFileSync(join(root, 'edge/modules.yaml'), yaml.modules)
  return root
}

const OUT = 'packages/edge/generated/links.json'

describe('the links command', () => {
  it('writes the generated file, and --check then finds it up to date', () => {
    const root = scratch()
    expect(runLinks(['--root', root], root)).toMatchObject({ exitCode: 0 })
    expect(JSON.parse(readFileSync(join(root, OUT), 'utf8'))).toMatchObject({ domain: 'example.invalid' })
    expect(runLinks(['--root', root, '--check'], root)).toMatchObject({ exitCode: 0 })
  })

  it('--check fails, writing nothing, when the file is missing or no longer what the registry generates', () => {
    const root = scratch()
    const missing = runLinks(['--root', root, '--check'], root)
    expect(missing.exitCode).toBe(1)
    expect(missing.stderr).toContain('missing')
    runLinks(['--root', root], root)
    writeFileSync(join(root, OUT), '{}\n')
    const stale = runLinks(['--root', root, '--check'], root)
    expect(stale.exitCode).toBe(1)
    expect(stale.stderr).toContain('pnpm --filter @myargus/edge links')
    expect(readFileSync(join(root, OUT), 'utf8')).toBe('{}\n')
  })

  it('exits 1 with the registry errors, writing nothing, for an invalid registry', () => {
    const root = scratch('zone: example.invalid\naccess: {}\nhosts: []\napi: { host: api.example.invalid, apps: [] }\n')
    const result = runLinks(['--root', root], root)
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('invalid')
  })

  it('exits 2 for an unknown option and for a registry it cannot read', () => {
    const root = scratch()
    expect(runLinks(['--bogus'], root).exitCode).toBe(2)
    expect(runLinks(['--root', root, '--registry', join(root, 'missing')], root).exitCode).toBe(2)
  })
})
