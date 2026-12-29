import { useEffect, useState } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { supabase } from './lib/supabase'
import SignIn from './pages/SignIn'
import LibraryView from './pages/LibraryView'
import ArticleReader from './pages/ArticleReader'
import SettingsView from './pages/SettingsView'
import { ThemeProvider } from './hooks/theme-context'
import { useOfflinePrefetch } from './hooks/useOfflinePrefetch'
import { useReadingViewSettings } from './hooks/use-reading-view-settings'
import type { Session } from '@supabase/supabase-js'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useOfflinePrefetch(session)
  // The reading theme colours the whole reader, including the library, not just the article.
  useReadingViewSettings()

  useEffect(() => {
    void supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
    })

    return () => subscription.unsubscribe()
  }, [])

  if (loading) return null

  return (
    <ThemeProvider>
      <Routes>
        <Route
          path="/signin"
          element={session ? <Navigate to="/" replace /> : <SignIn />}
        />
        <Route
          path="/article/:id"
          element={session ? <ArticleReader session={session} /> : <Navigate to="/signin" replace />}
        />
        <Route
          path="/settings"
          element={session ? <SettingsView session={session} /> : <Navigate to="/signin" replace />}
        />
        <Route
          path="/"
          element={session ? <LibraryView session={session} /> : <Navigate to="/signin" replace />}
        />
      </Routes>
    </ThemeProvider>
  )
}
