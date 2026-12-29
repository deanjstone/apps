import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createReadOnlyClient } from './cloudflare'
import { parseExternalTargets } from './complete'
import { diffExposure, exposureList, type ExposureDiff } from './exposure'
import { loadRegistry } from './load'
import { plan } from './plan'
import { readLiveSnapshot } from './reader'
import { renderPlan } from './render'
import { serialiseStoredPlan } from './stored'
import type { RegistryInput } from './types'

// `pnpm --filter @myargus/edge plan`: read live Cloudflare with the edge-plan token (or take a recorded
// snapshot file), run plan(), print it as Markdown. Exit 0 for a plan (with or without changes), 1 when
// the registry or snapshot is invalid, 2 for a usage, credential or Cloudflare-read problem.

export interface RunDeps {
  env: Record<string, string | undefined>
  fetch?: typeof fetch
  now?: () => Date
}

export interface RunResult {
  exitCode: number
  stdout: string
  stderr: string
}

interface Options {
  registry: string
  external?: string
  baseRegistry?: string
  snapshot?: string
  outJson?: string
  outMd?: string
  commit?: string
  edgeTree?: string
  analyticsDays?: number
}

const USAGE = `usage: plan [--registry <dir, default the repo edge/>] [--external <file, default <registry>/../packages/edge/external-targets.txt>]
            [--base-registry <dir>] [--snapshot <file>] [--out-json <file>] [--out-md <file>]
            [--commit <sha>] [--edge-tree <hash>] [--analytics-days <n>]
  Reads live Cloudflare with EDGE_PLAN_TOKEN and CLOUDFLARE_ACCOUNT_ID (read-only), unless --snapshot names a recorded snapshot.`

const VALUE_OPTIONS = ['--registry', '--external', '--base-registry', '--snapshot', '--out-json', '--out-md', '--commit', '--edge-tree', '--analytics-days'] as const

// The registry committed in this repo: `edge/`, two levels above this package's src/.
const COMMITTED_REGISTRY = fileURLToPath(new URL('../../../edge', import.meta.url))

// A relative path means relative to where the command was typed (pnpm sets INIT_CWD), not to packages/edge.
const parseArgs = (argv: string[], from: string): Options | string => {
  const values = new Map<string, string>()
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index] ?? ''
    if (!(VALUE_OPTIONS as readonly string[]).includes(flag)) return `unknown option ${flag}`
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) return `${flag} needs a value`
    values.set(flag, value)
    index += 1
  }
  const days = values.get('--analytics-days')
  if (days !== undefined && !/^[1-9][0-9]*$/.test(days)) return '--analytics-days must be a whole number of days'
  const path = (flag: string): string | undefined => {
    const value = values.get(flag)
    return value === undefined ? undefined : resolve(from, value)
  }
  return {
    registry: path('--registry') ?? COMMITTED_REGISTRY,
    external: path('--external'),
    baseRegistry: path('--base-registry'),
    snapshot: path('--snapshot'),
    outJson: path('--out-json'),
    outMd: path('--out-md'),
    commit: values.get('--commit'),
    edgeTree: values.get('--edge-tree'),
    analyticsDays: days === undefined ? undefined : Number(days),
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const zoneOf = (input: RegistryInput): string | undefined => (isRecord(input.apps) && typeof input.apps.zone === 'string' ? input.apps.zone : undefined)

const failure = (exitCode: number, message: string): RunResult => ({ exitCode, stdout: '', stderr: `${message}\n` })

export const runPlan = async (argv: string[], deps: RunDeps): Promise<RunResult> => {
  const options = parseArgs(argv, deps.env.INIT_CWD ?? process.cwd())
  if (typeof options === 'string') return failure(2, `${options}\n${USAGE}`)

  // This job holds the read-only token only. A write token in its environment is a wiring mistake: stop.
  const writeNames = Object.keys(deps.env).filter((name) => name.startsWith('EDGE_APPLY'))
  if (writeNames.length > 0) return failure(2, `refusing to run: ${writeNames.join(', ')} is set, and the plan job must never see the edge-apply token`)

  let head: RegistryInput
  try {
    head = loadRegistry(options.registry)
  } catch (error) {
    return failure(2, `could not read the registry in ${options.registry}: ${error instanceof Error ? error.message : 'unknown error'}`)
  }

  // Targets deployed from another repo or account are excused from target-not-deployed. The default
  // sits beside the repo's edge/ directory, so --registry <checkout>/edge finds <checkout>/packages/edge.
  const externalFile = options.external ?? resolve(options.registry, '..', 'packages/edge/external-targets.txt')
  let externalTargets: ReturnType<typeof parseExternalTargets>['targets'] = []
  if (existsSync(externalFile)) {
    try {
      const external = parseExternalTargets(readFileSync(externalFile, 'utf8'))
      if (external.errors.length > 0) {
        return failure(2, `could not read external targets in ${externalFile}: ${external.errors.map((finding) => finding.message).join('; ')}`)
      }
      externalTargets = external.targets
    } catch (error) {
      return failure(2, `could not read external targets in ${externalFile}: ${error instanceof Error ? error.message : 'unknown error'}`)
    }
  }

  const warnings: string[] = []
  let snapshot: unknown
  let capturedAt: string
  if (options.snapshot !== undefined) {
    try {
      snapshot = JSON.parse(readFileSync(options.snapshot, 'utf8'))
    } catch (error) {
      return failure(2, `could not read the snapshot ${options.snapshot}: ${error instanceof Error ? error.message : 'unknown error'}`)
    }
    capturedAt = isRecord(snapshot) && typeof snapshot.capturedAt === 'string' ? snapshot.capturedAt : (deps.now ?? (() => new Date()))().toISOString()
  } else {
    const token = deps.env.EDGE_PLAN_TOKEN
    const accountId = deps.env.CLOUDFLARE_ACCOUNT_ID
    if (token === undefined || token === '') return failure(2, 'EDGE_PLAN_TOKEN is not set: the read-only edge-plan token is needed to read Cloudflare')
    if (accountId === undefined || accountId === '') return failure(2, 'CLOUDFLARE_ACCOUNT_ID is not set')
    const zone = zoneOf(head)
    if (zone === undefined) return failure(2, `${options.registry}/apps.yaml has no zone`)
    try {
      const client = createReadOnlyClient({ token, fetch: deps.fetch })
      const read = await readLiveSnapshot(client, { accountId, zone, now: (deps.now ?? (() => new Date()))(), analyticsDays: options.analyticsDays })
      snapshot = read.snapshot
      capturedAt = read.snapshot.capturedAt
      warnings.push(...read.warnings)
    } catch (error) {
      return failure(2, `could not read Cloudflare: ${error instanceof Error ? error.message : 'unknown error'}`)
    }
  }

  const result = plan(head, snapshot, externalTargets)
  const exposure = exposureList(head)

  let exposureDiff: ExposureDiff | undefined
  let exposureNote: string | undefined
  if (options.baseRegistry === undefined) {
    exposureNote = 'no base registry given'
  } else {
    try {
      const base = exposureList(loadRegistry(options.baseRegistry))
      if (base.errors.length > 0) exposureNote = 'the base registry does not validate'
      else exposureDiff = diffExposure(base.items, exposure.items)
    } catch (error) {
      exposureNote = `the base registry could not be read: ${error instanceof Error ? error.message : 'unknown error'}`
    }
  }

  const markdown = renderPlan(result, { capturedAt, warnings, exposure: exposure.items, exposureDiff, exposureNote })
  try {
    if (options.outMd !== undefined) writeFileSync(options.outMd, markdown)
    if (options.outJson !== undefined) {
      writeFileSync(
        options.outJson,
        serialiseStoredPlan({ version: 1, edgeTree: options.edgeTree ?? null, commit: options.commit ?? null, capturedAt, plan: result }),
      )
    }
  } catch (error) {
    return failure(2, `could not write the output: ${error instanceof Error ? error.message : 'unknown error'}`)
  }

  return { exitCode: result.errors.length > 0 ? 1 : 0, stdout: markdown, stderr: warnings.map((warning) => `warning: ${warning}\n`).join('') }
}
