import type { ListedModule, ModuleMounts, MountedModule, NavModule } from './types'

const defaultApiBase = (id: string): string => `/api/${id}`

// A backend base is a path on the shell's own origin. An absolute URL or a protocol-relative
// one would hard-code a host into a module, which is what ADR-012 removes.
function checkApiBase(id: string, apiBase: string): string {
  if (!apiBase.startsWith('/') || apiBase.startsWith('//')) {
    throw new Error(`module ${id}: apiBase ${JSON.stringify(apiBase)} must be a same-origin path such as /api/${id}`)
  }
  return apiBase
}

// The listed modules that have a mount, in file order.
export function mountedModules(listed: readonly ListedModule[], mounts: ModuleMounts): MountedModule[] {
  return listed.flatMap((entry) => {
    const mount = mounts[entry.id]
    return mount === undefined ? [] : [{ ...entry, mount, apiBase: checkApiBase(entry.id, mount.apiBase ?? defaultApiBase(entry.id)) }]
  })
}

// The nav entries: the modules the shell routes itself, then the mounted ones, each in file order.
export function navModules(listed: readonly ListedModule[], mounts: ModuleMounts, shellServed: readonly string[]): NavModule[] {
  const shell = listed.filter(({ id }) => shellServed.includes(id)).map((entry): NavModule => ({ ...entry, served: 'shell' }))
  const mounted = listed.filter(({ id }) => mounts[id] !== undefined).map((entry): NavModule => ({ ...entry, served: 'mount' }))
  return [...shell, ...mounted]
}

interface MountCheck {
  listed: readonly ListedModule[]
  mounts: ModuleMounts
  shellServed: readonly string[]
  pending: readonly string[]
}

// Every module line must be accounted for: mounted, routed by the shell, or pending (its merge
// ticket has not landed, so the old standalone app still serves it). Anything else, and any
// mount or marker that no line lists, is a problem. Returns one message per problem.
export function mountProblems({ listed, mounts, shellServed, pending }: MountCheck): string[] {
  const ids = new Set(listed.map(({ id }) => id))
  const problems: string[] = []
  for (const { id, path } of listed) {
    const places = [mounts[id] !== undefined, shellServed.includes(id), pending.includes(id)].filter(Boolean).length
    if (places === 0) problems.push(`${id} (${path}) is listed in edge/modules.yaml but has no mount, no shell route and no pending marker`)
    if (mounts[id] !== undefined && pending.includes(id)) problems.push(`${id} is mounted but still marked pending: remove it from PENDING_MODULES`)
    if (mounts[id] !== undefined && shellServed.includes(id)) problems.push(`${id} is both mounted and shell-served: pick one`)
  }
  for (const id of Object.keys(mounts)) if (!ids.has(id)) problems.push(`mount ${id} has no line in edge/modules.yaml`)
  for (const id of shellServed) if (!ids.has(id)) problems.push(`shell-served module ${id} has no line in edge/modules.yaml`)
  for (const id of pending) if (!ids.has(id)) problems.push(`pending module ${id} has no line in edge/modules.yaml`)
  return problems
}
