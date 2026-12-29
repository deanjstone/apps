import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateLinks, serialiseLinks } from './links'
import { loadRegistry } from './load'
import type { RunResult } from './run'

// `pnpm --filter @myargus/edge links`: write the links file generated from the registry. With --check
// it writes nothing and fails when the committed file is not what the registry generates. Exit 0 done
// or up to date, 1 stale or an invalid registry, 2 a usage or read problem.

const REPO = fileURLToPath(new URL('../../../', import.meta.url))

const USAGE = `usage: links [--check] [--root <repo>] [--registry <dir, default <repo>/edge>] [--out <file, default packages/edge/generated/links.json>]`

export const runLinks = (argv: string[], from: string): RunResult => {
  const values = new Map<string, string>()
  let check = false
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index] ?? ''
    if (flag === '--check') {
      check = true
      continue
    }
    const value = argv[index + 1]
    if (!['--root', '--registry', '--out'].includes(flag) || value === undefined || value.startsWith('--')) {
      return { exitCode: 2, stdout: '', stderr: `bad option ${flag}\n${USAGE}\n` }
    }
    values.set(flag, resolve(from, value))
    index += 1
  }
  const root = values.get('--root') ?? REPO
  const out = values.get('--out') ?? join(root, 'packages/edge/generated/links.json')

  try {
    const result = generateLinks(loadRegistry(values.get('--registry') ?? join(root, 'edge')))
    if (result.links === undefined) {
      const lines = result.errors.map((error) => `${error.file}: [${error.code}] ${error.message}`)
      return { exitCode: 1, stdout: '', stderr: `links: the registry is invalid, so no links file was generated\n${lines.join('\n')}\n` }
    }
    const text = serialiseLinks(result.links)
    if (check) {
      const committed = existsSync(out) ? readFileSync(out, 'utf8') : undefined
      if (committed === text) return { exitCode: 0, stdout: `links: ${out} is up to date\n`, stderr: '' }
      return { exitCode: 1, stdout: '', stderr: `links: ${out} is ${committed === undefined ? 'missing' : 'not what the registry generates'}; run \`pnpm --filter @myargus/edge links\` and commit it\n` }
    }
    writeFileSync(out, text)
    return { exitCode: 0, stdout: `links: wrote ${out} (${result.links.entries.length} entries)\n`, stderr: '' }
  } catch (error) {
    return { exitCode: 2, stdout: '', stderr: `links: ${error instanceof Error ? error.message : 'unknown error'}\n` }
  }
}
