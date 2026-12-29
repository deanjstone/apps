import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useThemePreference } from '@/hooks/use-theme-preference'
import { supabase } from './lib/supabase'
import { routeFromHash, type Route } from './lib/nav'
import { themeCookieDomain } from './lib/theme-domain'
import AppLayout from './components/AppLayout'
import InstallPrompt from './components/InstallPrompt'
import Auth from './pages/Auth'
import Items from './pages/Items'
import Products from './pages/Products'
import Locations from './pages/Locations'
import Categories from './pages/Categories'
import LowStock from './pages/LowStock'
import Shopping from './pages/Shopping'
import Settings from './pages/Settings'

const PAGES: Record<Exclude<Route, 'settings'>, () => React.JSX.Element> = {
  items: Items,
  products: Products,
  locations: Locations,
  categories: Categories,
  lowstock: LowStock,
  shopping: Shopping,
}

function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => routeFromHash(window.location.hash))
  useEffect(() => {
    const onHashChange = () => setRoute(routeFromHash(window.location.hash))
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  return route
}

function useSession(): { session: Session | null; ready: boolean } {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => {
        setSession(data.session)
        setReady(true)
      })
      .catch((err: unknown) => {
        console.error('Failed to read the auth session', err)
      })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setReady(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  return { session, ready }
}

// The signed-in app. The theme choice comes from the root so the app switcher and Settings share it.
function SignedIn({ session, theme }: { session: Session; theme: ReturnType<typeof useThemePreference> }) {
  const route = useHashRoute()
  const Page = route === 'settings' ? null : PAGES[route]

  return (
    <AppLayout route={route} mode={theme.preference.mode} onModeChange={theme.setMode}>
      <InstallPrompt />
      {Page ? (
        // Keyed so a route change remounts rather than reusing state across pages.
        <Page key={route} />
      ) : (
        <Settings
          email={session.user.email}
          preference={theme.preference}
          onThemeChange={theme.setTheme}
          onModeChange={theme.setMode}
        />
      )}
    </AppLayout>
  )
}

export default function App() {
  const { session, ready } = useSession()
  // The one theme choice, above the sign-in gate so the signed-out screen follows a system appearance change too.
  const theme = useThemePreference({ cookieDomain: themeCookieDomain(window.location.hostname) })

  if (!ready) return null
  if (!session) return <Auth />
  return <SignedIn session={session} theme={theme} />
}
