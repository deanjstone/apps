import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'
import { loadRegistry, plan, planMatches } from '../src/index'
import { parseStoredPlan } from '../src/stored'
import { runPlan } from '../src/run'
import { ACCOUNT_ID, TOKEN, fakeFetch, recordedWorld } from './cloudflare-fake'
import { BASE_HOSTS, registryYaml, type Parts } from './helpers'

const NOW = new Date('2026-11-21T00:00:00Z')
const SNAPSHOTS = (name: string): string => fileURLToPath(new URL(`./fixtures/${name}.json`, import.meta.url))

let workdir = ''
beforeEach(() => {
  workdir = mkdtempSync(join(tmpdir(), 'edge-run-'))
})

const writeRegistry = (name: string, overrides: Partial<Parts> = {}): string => {
  const directory = join(workdir, name)
  const files = registryYaml(overrides)
  mkdirSync(directory)
  writeFileSync(join(directory, 'apps.yaml'), files.apps)
  writeFileSync(join(directory, 'exposed.yaml'), files.exposed)
  writeFileSync(join(directory, 'modules.yaml'), files.modules)
  return directory
}

const LIVE_ENV = { EDGE_PLAN_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID }

describe('runPlan with a recorded snapshot file', () => {
  it('prints an empty plan when live matches the registry, and exits 0', async () => {
    const registry = writeRegistry('head')

    const result = await runPlan(['--registry', registry, '--snapshot', SNAPSHOTS('matching-live')], { env: {}, now: () => NOW })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('Nothing to apply')
  })

  it('prints every create, with its key and the entry that asked for it', async () => {
    const registry = writeRegistry('head')

    const result = await runPlan(['--registry', registry, '--snapshot', SNAPSHOTS('empty-live')], { env: {}, now: () => NOW })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('10 creates, 0 updates, 0 deletes')
    expect(result.stdout).toContain('| dns | api.example.invalid |')
    expect(result.stdout).toContain('| workerRoute | api.example.invalid/reader/* |')
  })

  it('prints drift as left alone, never as a change', async () => {
    const registry = writeRegistry('head')

    const result = await runPlan(['--registry', registry, '--snapshot', SNAPSHOTS('drifted-live')], { env: {}, now: () => NOW })

    expect(result.stdout).toContain('Drift')
    expect(result.stdout).toContain('never changed or deleted')
    expect(result.stdout).toContain('0 deletes')
  })

  it('prints validation errors and exits 1, with no changes listed', async () => {
    const registry = writeRegistry('head', { hosts: [...BASE_HOSTS, BASE_HOSTS[0] ?? ''] })

    const result = await runPlan(['--registry', registry, '--snapshot', SNAPSHOTS('matching-live')], { env: {}, now: () => NOW })

    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain('duplicate-host')
    expect(result.stdout).toContain('No plan')
  })

  it('prints the exposure list, and how it changed against a base registry', async () => {
    const head = writeRegistry('head')
    const base = writeRegistry('base', { bypasses: [] })

    const result = await runPlan(
      ['--registry', head, '--base-registry', base, '--snapshot', SNAPSHOTS('matching-live')],
      { env: {}, now: () => NOW },
    )

    expect(result.stdout).toContain('Exposure list')
    expect(result.stdout).toContain('Added: bypass api.example.invalid/reader/mcp')
    expect(result.stdout).toContain('claude.ai connectors cannot do Access')
  })

  it('says the exposure list is unchanged when it is', async () => {
    const head = writeRegistry('head')

    const result = await runPlan(['--registry', head, '--base-registry', head, '--snapshot', SNAPSHOTS('matching-live')], { env: {}, now: () => NOW })

    expect(result.stdout).toContain('Exposure list changes: none')
  })

  it('says when there is no base to compare with, and still lists the current exposure', async () => {
    const head = writeRegistry('head')

    const result = await runPlan(['--registry', head, '--snapshot', SNAPSHOTS('matching-live')], { env: {}, now: () => NOW })

    expect(result.stdout).toContain('no base registry given')
    expect(result.stdout).toContain('bypass api.example.invalid/reader/mcp')
  })

  it('reads the external-targets list beside the registry and excuses its targets from target-not-deployed', async () => {
    const registry = writeRegistry('edge', {
      hosts: [...BASE_HOSTS, '{ host: budget.example.invalid, platform: pages, target: budget, audience: app, status: live }'],
      exposed: ['{ host: budget.example.invalid, audience: app, signup: invite, reason: invited people with app-managed accounts }'],
    })
    mkdirSync(join(workdir, 'packages/edge'), { recursive: true })
    writeFileSync(join(workdir, 'packages/edge/external-targets.txt'), 'pages budget  # deployed from another repo\n')

    const result = await runPlan(['--registry', registry, '--snapshot', SNAPSHOTS('matching-live')], { env: {}, now: () => NOW })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).not.toContain('target-not-deployed')
    expect(result.stdout).toContain('| pagesDomain | budget.example.invalid |')
  })

  it('writes the stored plan and the markdown to the files asked for', async () => {
    const head = writeRegistry('head')
    const json = join(workdir, 'plan.json')
    const markdown = join(workdir, 'plan.md')

    const result = await runPlan(
      ['--registry', head, '--snapshot', SNAPSHOTS('empty-live'), '--out-json', json, '--out-md', markdown, '--commit', 'abc123', '--edge-tree', 'def456'],
      { env: {}, now: () => NOW },
    )

    const stored = parseStoredPlan(readFileSync(json, 'utf8'))
    expect(stored).toMatchObject({ version: 1, commit: 'abc123', edgeTree: 'def456' })
    expect(planMatches(stored.plan, plan(loadRegistry(head), JSON.parse(readFileSync(SNAPSHOTS('empty-live'), 'utf8')))).match).toBe(true)
    expect(readFileSync(markdown, 'utf8')).toBe(result.stdout)
  })

  it('exits 2 with a usage line for an unknown option', async () => {
    const result = await runPlan(['--apply'], { env: {}, now: () => NOW })

    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('unknown option --apply')
  })
})

describe('runPlan reading Cloudflare', () => {
  it('reads with the edge-plan token, plans, and shows the read time in the display zone', async () => {
    const head = writeRegistry('head')
    const stub = fakeFetch(recordedWorld())

    const result = await runPlan(['--registry', head], { env: LIVE_ENV, fetch: stub.fetch, now: () => NOW })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('21 Nov 2026, 00:00 UTC')
    expect(stub.calls.length).toBeGreaterThan(5)
    expect(new Set(stub.calls.map((call) => call.authorization))).toEqual(new Set([`Bearer ${TOKEN}`]))
    expect(stub.calls.filter((call) => call.method !== 'GET').map((call) => call.pathname)).toEqual(['/client/v4/graphql'])
  })

  it('never prints the token', async () => {
    const head = writeRegistry('head')
    const stub = fakeFetch(recordedWorld())

    const result = await runPlan(['--registry', head], { env: LIVE_ENV, fetch: stub.fetch, now: () => NOW })

    expect(result.stdout + result.stderr).not.toContain(TOKEN)
  })

  it('exits 2 and makes no request when the token or the account id is missing', async () => {
    const head = writeRegistry('head')
    const stub = fakeFetch(recordedWorld())

    const noToken = await runPlan(['--registry', head], { env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID }, fetch: stub.fetch, now: () => NOW })
    const noAccount = await runPlan(['--registry', head], { env: { EDGE_PLAN_TOKEN: TOKEN }, fetch: stub.fetch, now: () => NOW })

    expect(noToken.exitCode).toBe(2)
    expect(noToken.stderr).toContain('EDGE_PLAN_TOKEN')
    expect(noAccount.exitCode).toBe(2)
    expect(noAccount.stderr).toContain('CLOUDFLARE_ACCOUNT_ID')
    expect(stub.calls).toEqual([])
  })

  it('refuses to run when any edge-apply value is in the environment, and makes no request', async () => {
    const head = writeRegistry('head')
    const stub = fakeFetch(recordedWorld())

    const result = await runPlan(['--registry', head], { env: { ...LIVE_ENV, EDGE_APPLY_TOKEN: 'x' }, fetch: stub.fetch, now: () => NOW })

    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('EDGE_APPLY_TOKEN')
    expect(stub.calls).toEqual([])
  })

  it('exits 2 with Cloudflare\'s reason when a read fails, and prints no plan', async () => {
    const head = writeRegistry('head')
    const stub = fakeFetch(
      recordedWorld((call) =>
        call.pathname.endsWith('/dns_records') ? { status: 403, body: { success: false, errors: [{ code: 10000, message: 'Authentication error' }] } } : undefined,
      ),
    )

    const result = await runPlan(['--registry', head], { env: LIVE_ENV, fetch: stub.fetch, now: () => NOW })

    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('Authentication error')
    expect(result.stdout).toBe('')
  })

  it('carries an Analytics warning into the output', async () => {
    const head = writeRegistry('head')
    const stub = fakeFetch(recordedWorld((call) => (call.pathname.endsWith('/graphql') ? { data: null, errors: [{ message: 'not authorized' }] } : undefined)))

    const result = await runPlan(['--registry', head], { env: LIVE_ENV, fetch: stub.fetch, now: () => NOW })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('Analytics was not read')
    expect(result.stderr).toContain('Analytics was not read')
  })
})
