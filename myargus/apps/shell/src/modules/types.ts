import type { ComponentType } from 'react'
import type { Session } from '@supabase/supabase-js'

// One line of edge/modules.yaml: an in-app route inside a PWA host (ADR-012, decision 3).
export interface ListedModule {
  host: string
  id: string
  path: string
  label: string
}

// What the shell hands a module when it mounts it. `apiBase` is a same-origin path prefix
// (`/api/<module>` by default), never a host: the module builds every backend URL from it.
// `session` is the shell's own: a module is only ever rendered behind the sign-in gate, and a
// module with no Supabase use ignores it.
export interface ModuleProps {
  apiBase: string
  session: Session
}

// The code half of a module. `load` is a dynamic import, so the module's bundle is fetched
// when its path is first visited. The default export renders the module's own `<Routes>`,
// relative to the module's path.
export interface ModuleMount {
  load: () => Promise<{ default: ComponentType<ModuleProps> }>
  // Only for a backend that is not at `/api/<id>`. Must stay a same-origin path.
  apiBase?: string
}

export type ModuleMounts = Readonly<Record<string, ModuleMount>>

export interface MountedModule extends ListedModule {
  mount: ModuleMount
  apiBase: string
}

// A module that has a nav entry. `shell` modules are routed by App itself; `mount` modules
// are rendered by `moduleRoutes`.
export interface NavModule extends ListedModule {
  served: 'shell' | 'mount'
}
