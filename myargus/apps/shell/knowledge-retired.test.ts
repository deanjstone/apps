// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

// issue: knowledge.example.invalid is retired. issue: the standalone /knowledge/ app is retired
// too. Knowledge is a module of the shell; nothing may build, copy, deploy or link the standalone app
// or its subdomain again.

const repoRoot = path.join(__dirname, '../..')
const read = (file: string) => readFileSync(path.join(repoRoot, file), 'utf8')

describe('the standalone knowledge app is retired', () => {
  it('has no workspace of its own', () => {
    expect(existsSync(path.join(repoRoot, 'apps/knowledge'))).toBe(false)
  })

  it('has no base path or standalone build anywhere in the shell', () => {
    expect(existsSync(path.join(__dirname, 'src/modules/knowledge/lib/base-path.ts'))).toBe(false)
    expect(read('apps/shell/vite.config.ts')).not.toMatch(/\bbase:/)
    expect(read('apps/shell/package.json')).not.toContain('build:standalone')
  })

  it('ships no Worker config or standalone headers', () => {
    expect(existsSync(path.join(__dirname, 'wrangler.jsonc'))).toBe(false)
    expect(existsSync(path.join(__dirname, 'standalone'))).toBe(false)
  })

  it.each(['deploy.sh'])('%s does not build, copy or deploy it', (file) => {
    const text = read(file)
    expect(text).not.toContain('apps/knowledge')
    expect(text).not.toContain('@myargus/knowledge')
    expect(text).not.toContain('dist-standalone')
    expect(text).not.toContain('--project-name=knowledge')
    expect(text).not.toContain('--project-name knowledge')
    expect(text).not.toContain('knowledge-subdomain')
  })

  it('still probes the route, so a deploy that loses the module fails its verify step', () => {
    expect(read('deploy.sh')).toContain('verify_knowledge_path')
  })

  it.each([
    'apps/stockade/src/lib/apps.ts',
    'apps/reader/src/lib/apps.ts',
    'apps/shell/src/lib/apps.ts',
  ])('%s links no app to the retired host', (file) => {
    expect(read(file)).not.toContain('knowledge.example.invalid')
  })
})
