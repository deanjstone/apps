import { Component, Suspense, lazy, useState, type ErrorInfo, type ReactNode } from 'react'
import { Route } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { Button } from '@/components/ui/button'
import type { MountedModule } from './types'

interface BoundaryProps {
  label: string
  onRetry: () => void
  children: ReactNode
}

// A module that throws, or whose bundle fails to load, takes down its own route area only: the
// shell frame above it (header, nav, sign-out) keeps rendering.
class ModuleErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`module ${this.props.label} failed`, error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="space-y-3 p-6">
        <p className="text-foreground">{this.props.label} could not be shown.</p>
        <Button
          variant="outline"
          onClick={() => {
            this.setState({ failed: false })
            this.props.onRetry()
          }}
        >
          Try again
        </Button>
      </div>
    )
  }
}

function ModuleHost({ module, session }: { module: MountedModule; session: Session }) {
  // A retry builds a new lazy component: React.lazy keeps a rejected import for good.
  const [Module, setModule] = useState(() => lazy(module.mount.load))

  return (
    <ModuleErrorBoundary label={module.label} onRetry={() => setModule(() => lazy(module.mount.load))}>
      <Suspense fallback={<p className="p-6 text-muted-foreground">Loading {module.label}</p>}>
        <Module apiBase={module.apiBase} session={session} />
      </Suspense>
    </ModuleErrorBoundary>
  )
}

// The routes of the mounted modules, for App to place inside the shell layout route. Each module
// owns its path and everything under it (`/<path>/*`). `key` keeps one module's error or loaded
// state from carrying over to the next module the router renders in the same slot.
export function moduleRoutes(modules: readonly MountedModule[], session: Session): ReactNode[] {
  return modules.map((module) => (
    <Route key={module.id} path={`${module.path}/*`} element={<ModuleHost key={module.id} module={module} session={session} />} />
  ))
}
