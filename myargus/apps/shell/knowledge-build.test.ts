// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// Asserts on the shell's build output with the knowledge module in it: the one
// bundle of example.invalid serves /knowledge as a module, the workers it runs ship as hashed assets, and
// the only file under /knowledge/ is the kill switch that retires the old standalone worker.

// Build already produced apps/shell/dist (scripts/check.sh and CI run Build before Test, and turbo
// restores dist on a cache hit), so the assertions read it instead of building a second time. A bare
// `vitest` with no dist builds once into a temp dir, in a child process: under `--coverage` the v8
// inspector instruments all of Vite and Rollup, which made an in-process build ~1.6x slower and pushed
// it past the test timeout on the loaded self-hosted runner. SHELL_DIST points the test at another
// output directory.
const execFileAsync = promisify(execFile)
const buildTimeout = 600_000
const appDir = __dirname
const viteBin = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js')
const builtDir = process.env.SHELL_DIST ?? path.join(appDir, 'dist')
let fallbackRoot: string | undefined
afterAll(() => {
  if (fallbackRoot) rmSync(fallbackRoot, { recursive: true, force: true })
})

async function resolveBuildOutput(): Promise<string> {
  if (existsSync(path.join(builtDir, 'index.html'))) return builtDir
  fallbackRoot = mkdtempSync(path.join(tmpdir(), 'shell-build-'))
  const outDir = path.join(fallbackRoot, 'default')
  const { NODE_V8_COVERAGE: _coverageDir, ...env } = process.env
  await execFileAsync(
    process.execPath,
    [viteBin, 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'silent'],
    { cwd: appDir, env, timeout: buildTimeout },
  )
  return outDir
}

function localRefs(html: string): string[] {
  return [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map(match => match[1])
    .filter(ref => !/^(https?:)?\/\//.test(ref))
}

function jsAssets(dir: string): Array<{ name: string; source: string }> {
  return readdirSync(path.join(dir, 'assets'))
    .filter(name => name.endsWith('.js'))
    .map(name => ({ name, source: readFileSync(path.join(dir, 'assets', name), 'utf8') }))
}

describe('vite build — knowledge as a module of the shell', () => {
  let outDir = ''

  beforeAll(async () => {
    outDir = await resolveBuildOutput()
  }, buildTimeout + 30_000)

  it('serves every asset of the page from the root, and they all exist', () => {
    const refs = localRefs(readFileSync(path.join(outDir, 'index.html'), 'utf8'))
    expect(refs.some(ref => ref.startsWith('/assets/') && ref.endsWith('.js'))).toBe(true)
    for (const ref of refs) {
      expect(ref.startsWith('/knowledge/'), `${ref} is under the retired /knowledge/ base`).toBe(false)
      expect(existsSync(path.join(outDir, ref.replace(/^\//, ''))), `${ref} missing from dist`).toBe(true)
    }
  })

  it('builds no page of its own for /knowledge: the SPA serves it', () => {
    expect(existsSync(path.join(outDir, 'knowledge/index.html'))).toBe(false)
    expect(existsSync(path.join(outDir, 'knowledge/manifest.json'))).toBe(false)
    expect(existsSync(path.join(outDir, 'knowledge/assets'))).toBe(false)
  })

  it('loads the module lazily: the entry bundle holds neither of its stores', () => {
    const html = readFileSync(path.join(outDir, 'index.html'), 'utf8')
    const entry = /<script[^>]*type="module"[^>]*src="\/assets\/([^"]+\.js)"/.exec(html)?.[1]
    expect(entry, 'no module entry script in index.html').toBeDefined()
    const source = readFileSync(path.join(outDir, 'assets', entry!), 'utf8')
    expect(source).not.toContain('ai-knowledge-graph')
    expect(source).not.toContain('opfs-ahp://ai-knowledge')
    expect(jsAssets(outDir).some(asset => asset.source.includes('ai-knowledge-graph'))).toBe(true)
  })

  it('ships the PGlite worker under the same data directory the standalone app used', () => {
    expect(jsAssets(outDir).filter(asset => asset.source.includes('opfs-ahp://ai-knowledge')).length).toBeGreaterThan(0)
  })

  it('emits no root-absolute /knowledge/ URL in the JS', () => {
    const offenders = jsAssets(outDir).flatMap(({ name, source }) =>
      [...source.matchAll(/["'`]\/knowledge\/(?:assets|sw\.js|manifest)[^"'`]{0,60}/g)].map(match => `${name}: ${match[0]}`))
    expect(offenders).toEqual([])
  })

  it('registers no service worker and caches nothing under the old name', () => {
    for (const { name, source } of jsAssets(outDir)) {
      expect(source, name).not.toContain('serviceWorker.register')
      expect(source, name).not.toContain('knowledge-v1')
    }
  })

  it('ships the kill switch at the old worker URL, byte for byte', () => {
    const published = readFileSync(path.join(outDir, 'knowledge/sw.js'), 'utf8')
    expect(published).toBe(readFileSync(path.join(appDir, 'public/knowledge/sw.js'), 'utf8'))
    expect(published).not.toContain("addEventListener('fetch'")
    expect(published).toContain('unregister()')
  })
})
