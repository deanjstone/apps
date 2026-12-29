import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkComplete, parseExternalTargets, type CompleteFinding } from './complete'
import { loadRegistry } from './load'
import { findConfigs } from './run-routes'
import type { RunResult } from './run'

// `pnpm --filter @myargus/edge complete`: the completeness check of the new-app recipe. Every wrangler
// config of the repo needs a registry entry, and every serving entry needs its config (or a line in
// packages/edge/external-targets.txt). Prints one line per finding. Exit 0 complete, 1 findings, 2 a
// usage or read problem.

const REPO = fileURLToPath(new URL('../../../', import.meta.url))

const USAGE = `usage: complete [--root <repo>] [--registry <dir, default <repo>/edge>] [--external <file, default packages/edge/external-targets.txt>]`

const render = (finding: CompleteFinding): string => `${finding.file}: [${finding.code}] ${finding.message}`

export const runComplete = (argv: string[], from: string): RunResult => {
  const values = new Map<string, string>()
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index] ?? ''
    const value = argv[index + 1]
    if (!['--root', '--registry', '--external'].includes(flag) || value === undefined || value.startsWith('--')) {
      return { exitCode: 2, stdout: '', stderr: `${flag === '' ? 'missing option' : `bad option ${flag}`}\n${USAGE}\n` }
    }
    values.set(flag, resolve(from, value))
  }
  const root = values.get('--root') ?? REPO
  const registryDirectory = values.get('--registry') ?? join(root, 'edge')
  const externalFile = values.get('--external') ?? join(root, 'packages/edge/external-targets.txt')

  try {
    const external = parseExternalTargets(existsSync(externalFile) ? readFileSync(externalFile, 'utf8') : '')
    const configs = findConfigs(root)
    const findings = [...external.errors, ...checkComplete(loadRegistry(registryDirectory), configs, external.targets)]
    if (findings.length === 0) {
      return { exitCode: 0, stdout: `complete: ok (${configs.length} configs, ${external.targets.length} external)\n`, stderr: '' }
    }
    const lines = findings.map(render)
    return { exitCode: 1, stdout: `${lines.join('\n')}\ncomplete: ${findings.length} finding${findings.length === 1 ? '' : 's'}\n`, stderr: '' }
  } catch (error) {
    return { exitCode: 2, stdout: '', stderr: `complete: ${error instanceof Error ? error.message : 'unknown error'}\n` }
  }
}
