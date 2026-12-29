import { LISTED_MODULES } from './listed'
import { mountedModules, navModules } from './resolve'
import type { ModuleMounts } from './types'

// The mounts: one entry per module that lives inside this SPA, keyed by its id in
// edge/modules.yaml. A merge ticket adds its entry here and removes its id from PENDING_MODULES.
// The default export of the module's file renders its own <Routes>. Nothing else changes: the
// route, the nav entry and the backend base follow from the line in edge/modules.yaml.
export const MOUNTS: ModuleMounts = {
  briefings: { load: () => import('@/modules/briefings') },
  jobs: { load: () => import('@/modules/jobs') },
  knowledge: { load: () => import('@/modules/knowledge') },
}

// Modules the shell routes itself in App.tsx. None today: every listed module mounts through MOUNTS.
export const SHELL_SERVED_MODULES: readonly string[] = []

// Listed in edge/modules.yaml, but still a separate app served at /<id>/ until its merge ticket
// lands. They get no nav entry and no route here; the check that
// every listed module is accounted for lets them through, and fails when one is also mounted.
export const PENDING_MODULES: readonly string[] = []

export const MOUNTED_MODULES = mountedModules(LISTED_MODULES, MOUNTS)
export const NAV_MODULES = navModules(LISTED_MODULES, MOUNTS, SHELL_SERVED_MODULES)
