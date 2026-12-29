import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadRegistry } from './load'
import { checkRoutes, parseLegacyRoutes, readConfigRoutes, type ConfigFile, type RouteFinding } from './routes'
import type { RunResult } from './run'

// `pnpm --filter @myargus/edge routes`: the shared check on app routes. Reads every wrangler config in
// the repo, compares its routes with the registry in edge/ and the list of legacy routes, and prints
// one line per finding. Exit 0 clean, 1 findings, 2 a usage or read problem.

const REPO = fileURLToPath(new URL('../../../', import.meta.url))
const CONFIG_NAME = /^wrangler\.(toml|json|jsonc)$/
// Where an app keeps its config: the repo root (the Pages project) and one level under each workspace
// directory. A config deeper than that is not a workspace's own.
const WORKSPACE_DIRECTORIES = ['apps', 'packages', 'workers']

const USAGE = `usage: routes [--root <repo>] [--registry <dir, default <repo>/edge>] [--legacy <file, default packages/edge/legacy-routes.txt>]`

const configsIn = (root: string, directory: string): string[] =>
  readdirSync(join(root, directory), { withFileTypes: true })
    .filter((item) => item.isFile() && CONFIG_NAME.test(item.name))
    .map((item) => (directory === '' ? item.name : `${directory}/${item.name}`))

// Every wrangler config of the repo, repo-relative with forward slashes, in a stable order.
export const findConfigs = (root: string): ConfigFile[] => {
  const directories = ['']
  for (const parent of WORKSPACE_DIRECTORIES) {
    if (!existsSync(join(root, parent))) continue
    for (const item of readdirSync(join(root, parent), { withFileTypes: true })) {
      if (item.isDirectory() && item.name !== 'node_modules') directories.push(`${parent}/${item.name}`)
    }
  }
  return directories
    .flatMap((directory) => configsIn(root, directory))
    .sort()
    .map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }))
}

const render = (finding: RouteFinding): string => `${finding.file}: [${finding.code}] ${finding.message}`

export const runRoutes = (argv: string[], from: string): RunResult => {
  const values = new Map<string, string>()
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index] ?? ''
    const value = argv[index + 1]
    if (!['--root', '--registry', '--legacy'].includes(flag) || value === undefined || value.startsWith('--')) {
      return { exitCode: 2, stdout: '', stderr: `${flag === '' ? 'missing option' : `bad option ${flag}`}\n${USAGE}\n` }
    }
    values.set(flag, resolve(from, value))
  }
  const root = values.get('--root') ?? REPO
  const registryDirectory = values.get('--registry') ?? join(root, 'edge')
  const legacyFile = values.get('--legacy') ?? join(root, 'packages/edge/legacy-routes.txt')

  try {
    const legacy = parseLegacyRoutes(existsSync(legacyFile) ? readFileSync(legacyFile, 'utf8') : '')
    const configs = findConfigs(root)
    const findings = [...legacy.errors, ...checkRoutes(loadRegistry(registryDirectory), configs, legacy.routes)]
    const routes = configs.reduce((total, config) => total + readConfigRoutes(config.path, config.text).routes.length, 0)
    if (findings.length === 0) {
      return { exitCode: 0, stdout: `routes: ok (${configs.length} configs, ${routes} routes, ${legacy.routes.length} legacy)\n`, stderr: '' }
    }
    const lines = findings.map(render)
    return { exitCode: 1, stdout: `${lines.join('\n')}\nroutes: ${findings.length} finding${findings.length === 1 ? '' : 's'}\n`, stderr: '' }
  } catch (error) {
    return { exitCode: 2, stdout: '', stderr: `routes: ${error instanceof Error ? error.message : 'unknown error'}\n` }
  }
}
