import { createContext, useCallback, useContext, useLayoutEffect, useRef } from 'react'
import { Link, useLocation, useNavigate, useResolvedPath, type LinkProps, type NavigateOptions, type To } from 'react-router-dom'
import { PageTransitionProvider, usePageTransition } from '@/components/ui/page-transition'

// The sweep between the shell's pages (the page-transition item). The
// band starts on the press and the new page appears behind it a few frames in, so the press still
// paints inside the 200 ms budget; the rest of the sweep plays over the page that is already there.
// Reduced motion, no WebGL, a lost context and a theme without tokens are a plain cut: the item
// navigates straight away and no sweep starts.
export const SWEEP = { sweepMs: 600, outroMs: 220, midpoint: 0.3 } as const

// A navigation that never commits must not hold the sweep open for ever.
const SETTLE_TIMEOUT_MS = 1000

type Go = (to: To, options?: NavigateOptions) => Promise<void>

const TransitionContext = createContext<Go | null>(null)

// React Router commits a navigation in a transition, so `navigate()` returns before the new page is
// on screen. The sweep waits for the commit, otherwise its midpoint would reveal the old page.
function Navigator({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate()
  const { key } = useLocation()
  const { transition } = usePageTransition()
  const settle = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    settle.current?.()
  }, [key])

  const go = useCallback<Go>(
    (to, options) =>
      transition(
        () =>
          new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, SETTLE_TIMEOUT_MS)
            settle.current = () => {
              clearTimeout(timer)
              settle.current = null
              resolve()
            }
            void navigate(to, options)
          }),
        SWEEP,
      ),
    [navigate, transition],
  )

  return <TransitionContext.Provider value={go}>{children}</TransitionContext.Provider>
}

export function ShellTransitionProvider({ children }: { children: React.ReactNode }) {
  return (
    <PageTransitionProvider>
      <Navigator>{children}</Navigator>
    </PageTransitionProvider>
  )
}

const isPlainLeftClick = (event: React.MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

// A drop-in `Link`: a plain click on another page sweeps; anything the browser should handle (a
// modified click, a target, the page already shown) and any use outside the provider is a normal link.
export function TransitionLink({ onClick, to, replace, state, target, ...props }: LinkProps) {
  const go = useContext(TransitionContext)
  const location = useLocation()
  const resolved = useResolvedPath(to)

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (!go || event.defaultPrevented || !isPlainLeftClick(event) || (target && target !== '_self')) return
    if (resolved.pathname + resolved.search === location.pathname + location.search) return
    event.preventDefault()
    go(to, { replace, state }).catch((error: unknown) => {
      console.error('Page transition failed', error)
    })
  }

  return <Link to={to} replace={replace} state={state} target={target} onClick={handleClick} {...props} />
}
