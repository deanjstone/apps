import { readConfigApp, type ConfigFile } from './routes'
import { readRegistry } from './registry'
import type { RegistryInput } from './types'

// The completeness check of the new-app recipe (docs/new-app-recipe.md, ADR-012, spec issue
// slice 7). An app is the code in this repo that Cloudflare serves (a wrangler config) plus its
// entries in edge/apps.yaml, and the recipe needs both. This fails when one half is missing:
//   - a config whose Worker or Pages project no registry entry targets (code with no entry), or
//   - an entry that serves (live, alias, redirect) whose target has no config in this repo (an entry
//     with no code), unless the external list says the code lives in another repo.
// It reads the registry and the configs only: no Cloudflare call, no token. What the registry itself
// must satisfy (a reason on every exposure, a bypass only under the api host, ...) stays plan()'s job.

export type CompletePlatform = 'pages' | 'worker'

// A target whose code is deployed from another repo (a separate or third-party app), so this repo has no config for it.
export interface ExternalTarget {
  platform: CompletePlatform
  target: string
}

export type CompleteCode =
  | 'registry-invalid'
  | 'config-unreadable'
  | 'config-no-name'
  | 'app-not-registered'
  | 'entry-without-code'
  | 'external-bad-line'
  | 'external-stale'

export interface CompleteFinding {
  code: CompleteCode
  file: string
  subject: string
  message: string
}

interface Target {
  platform: CompletePlatform
  name: string
  // The entry that names it: a host, or an `api.<zone>/<app>` path key.
  entry: string
  status: string
}

// An entry that serves traffic today, so its code must exist.
const SERVING: readonly string[] = ['live', 'alias', 'redirect']

const key = (platform: CompletePlatform, name: string): string => `${platform} ${name}`

export const parseExternalTargets = (text: string): { targets: ExternalTarget[]; errors: CompleteFinding[] } => {
  const targets: ExternalTarget[] = []
  const errors: CompleteFinding[] = []
  const seen = new Set<string>()
  text.split('\n').forEach((raw, index) => {
    const hash = raw.indexOf('#')
    const line = (hash === -1 ? raw : raw.slice(0, hash)).trim()
    const reason = hash === -1 ? '' : raw.slice(hash + 1).trim()
    if (line === '') return
    const subject = `line ${index + 1}`
    const bad = (message: string): void => {
      errors.push({ code: 'external-bad-line', file: 'external-targets', subject, message: `${subject}: ${message}` })
    }
    const fields = line.split(/\s+/)
    const [platform, target] = fields
    if (fields.length !== 2 || target === undefined || (platform !== 'pages' && platform !== 'worker')) {
      return bad('is not "<pages|worker> <target>  # <reason>"')
    }
    if (reason === '') return bad(`${platform} ${target} has no reason after the #: say where its code lives`)
    if (seen.has(key(platform, target))) return bad(`repeats ${platform} ${target}`)
    seen.add(key(platform, target))
    targets.push({ platform, target })
  })
  return { targets, errors }
}

export const checkComplete = (input: RegistryInput, configs: ConfigFile[], external: ExternalTarget[]): CompleteFinding[] => {
  const read = readRegistry(input)
  if (read.registry === undefined || read.errors.length > 0) {
    return read.errors.map((error) => ({
      code: 'registry-invalid',
      file: `edge/${error.file}.yaml`,
      subject: error.subject,
      message: `${error.code}: ${error.message}`,
    }))
  }
  const registry = read.registry

  const targets: Target[] = []
  for (const host of registry.hosts) {
    if ((host.platform === 'pages' || host.platform === 'worker') && host.target !== undefined) {
      targets.push({ platform: host.platform, name: host.target, entry: host.host, status: host.status })
    } else if (host.platform === 'tunnel' && host.target !== undefined) {
      // A tunnel host may name the Worker that takes it over at its phase 4 cutover; keep that
      // Worker's config registered before the cutover.
      targets.push({ platform: 'worker', name: host.target, entry: host.host, status: host.status })
    }
  }
  for (const app of registry.apiApps) {
    if (app.worker !== undefined) {
      targets.push({ platform: 'worker', name: app.worker, entry: `${registry.apiHost}${app.path}`, status: app.status })
    }
  }
  const targeted = new Set(targets.map((target) => key(target.platform, target.name)))

  const findings: CompleteFinding[] = []
  const have = new Set<string>()

  const ordered = [...configs].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
  for (const config of ordered) {
    const app = readConfigApp(config.path, config.text)
    if (app.error !== undefined) {
      findings.push({ code: 'config-unreadable', file: config.path, subject: config.path, message: `${config.path}: ${app.error}` })
    } else if (app.name === undefined) {
      findings.push({
        code: 'config-no-name',
        file: config.path,
        subject: config.path,
        message: `${config.path} has no name, so no registry entry can be matched to it. Give the ${app.platform === 'pages' ? 'Pages project' : 'Worker'} a name.`,
      })
    } else {
      have.add(key(app.platform, app.name))
      if (!targeted.has(key(app.platform, app.name))) {
        const field = app.platform === 'pages' ? 'a host entry with platform: pages and target' : 'a host entry with platform: worker and target (a UI), or an api app with worker'
        findings.push({
          code: 'app-not-registered',
          file: config.path,
          subject: app.name,
          message: `${config.path} deploys the ${app.platform === 'pages' ? 'Pages project' : 'Worker'} ${app.name}, but no entry in edge/apps.yaml names it. Add ${field}: ${app.name}; status planned is enough to start (docs/new-app-recipe.md, step 1).`,
        })
      }
    }
  }

  const excused = new Set(external.map((item) => key(item.platform, item.target)))
  for (const target of targets) {
    if (!SERVING.includes(target.status)) continue
    const id = key(target.platform, target.name)
    if (have.has(id) || excused.has(id)) continue
    findings.push({
      code: 'entry-without-code',
      file: 'edge/apps.yaml',
      subject: target.entry,
      message: `${target.entry} is ${target.status} and targets the ${target.platform === 'pages' ? 'Pages project' : 'Worker'} ${target.name}, but no wrangler config in this repo has that name. Add the app's config, or, when its code is deployed from another repo, list "${target.platform} ${target.name}  # <where it lives>" in packages/edge/external-targets.txt.`,
    })
  }

  for (const item of external) {
    const id = key(item.platform, item.target)
    const subject = `${item.platform} ${item.target}`
    if (have.has(id)) {
      findings.push({ code: 'external-stale', file: 'external-targets', subject, message: `external-targets lists ${subject}, but this repo now has its wrangler config. Delete the line: the list only shrinks.` })
    } else if (!targeted.has(id)) {
      findings.push({ code: 'external-stale', file: 'external-targets', subject, message: `external-targets lists ${subject}, but no entry in edge/apps.yaml targets it. Delete the line.` })
    }
  }

  return findings
}
