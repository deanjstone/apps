import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runComplete } from '../src/run-complete'
import { registryYaml } from './helpers'

// A scratch repo: the registry in edge/ and whatever files a case writes.
const scratch = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), 'edge-complete-'))
  const yaml = registryYaml()
  const all: Record<string, string> = { 'edge/apps.yaml': yaml.apps, 'edge/exposed.yaml': yaml.exposed, 'edge/modules.yaml': yaml.modules, ...files }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

// The configs that make the helpers' base registry (myargus and reader on Pages, reader-api) complete.
const COMPLETE: Record<string, string> = {
  'wrangler.toml': 'name = "myargus"\npages_build_output_dir = "apps/shell/dist"',
  'apps/reader/wrangler.toml': 'name = "reader"\npages_build_output_dir = "dist"',
  'workers/reader-api/wrangler.toml': 'name = "reader-api"',
}

describe('the complete command', () => {
  it('exits 0 and counts what it read when every app has its entry and code', () => {
    const root = scratch(COMPLETE)
    const result = runComplete(['--root', root], root)
    expect(result).toMatchObject({ exitCode: 0, stderr: '' })
    expect(result.stdout).toBe('complete: ok (3 configs, 0 external)\n')
  })

  it('exits 1 and prints one line per finding for a Worker with no entry', () => {
    const root = scratch({ ...COMPLETE, 'workers/new-app/wrangler.toml': 'name = "new-app"' })
    const result = runComplete(['--root', root], root)
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain('workers/new-app/wrangler.toml: [app-not-registered]')
    expect(result.stdout).toContain('complete: 1 finding\n')
  })

  it('exits 1 for a live entry with no config, and 0 once the external list excuses it', () => {
    const { 'apps/reader/wrangler.toml': _reader, ...without } = COMPLETE
    const failing = scratch(without)
    expect(runComplete(['--root', failing], failing).stdout).toContain('[entry-without-code]')
    const excused = scratch({ ...without, 'packages/edge/external-targets.txt': 'pages reader  # deployed from the reader repo\n' })
    expect(runComplete(['--root', excused], excused)).toMatchObject({ exitCode: 0 })
  })

  it('reports a malformed line of the external list', () => {
    const root = scratch({ ...COMPLETE, 'packages/edge/external-targets.txt': 'nonsense\n' })
    const result = runComplete(['--root', root], root)
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain('[external-bad-line]')
  })

  it('exits 2 for an unknown option and for a missing registry', () => {
    expect(runComplete(['--nope', 'x'], '/').exitCode).toBe(2)
    const empty = mkdtempSync(join(tmpdir(), 'edge-complete-empty-'))
    expect(runComplete(['--root', empty], empty).exitCode).toBe(2)
  })
})

describe('the committed repo', () => {
  it('is complete: every wrangler config has its entry in edge/apps.yaml and every serving entry its config', () => {
    const root = fileURLToPath(new URL('../../../', import.meta.url))
    const result = runComplete([], root)
    expect(result.stdout).toMatch(/^complete: ok /)
    expect(result.exitCode).toBe(0)
  })
})

describe('the recipe', () => {
  it('names every code the check can report, so the table cannot drift from the check', () => {
    const recipe = readFileSync(fileURLToPath(new URL('../../../docs/new-app-recipe.md', import.meta.url)), 'utf8')
    const codes = ['registry-invalid', 'config-unreadable', 'config-no-name', 'app-not-registered', 'entry-without-code', 'external-bad-line', 'external-stale']
    for (const code of codes) expect(recipe, code).toContain(`\`${code}\``)
  })
})
