import { useCallback, useEffect, useRef, useState } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useThemePreference } from '@/hooks/use-theme-preference'
import { supabase } from './lib/supabase'
import { themeCookieDomain } from './lib/theme-domain'
import SignIn from './pages/SignIn'
import Home from './pages/Home'
import Profile from './pages/Profile'
import { SettingsRoute } from './pages/Settings'
import Passkeys from './pages/settings/Passkeys'
import PasskeyGate from './components/PasskeyGate'
import PasskeyCheckFailed from './components/PasskeyCheckFailed'
import { loadPasskeyStatus, type PasskeyStatus } from './lib/passkey-status'
import ShellLayout from './components/ShellLayout'
import { moduleRoutes } from './modules/ModuleRoutes'
import { MOUNTED_MODULES } from './modules/registry'
import type { Session } from '@supabase/supabase-js'

export default function App() {
  // The one theme choice, above the sign-in gate so the signed-out screen follows a system appearance change too.
  const theme = useThemePreference({ cookieDomain: themeCookieDomain(window.location.hostname) })
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [passkeyCheck, setPasskeyCheck] = useState<{ userId: string; status: PasskeyStatus } | null>(null)
  const userId = session?.user.id ?? null
  const latestUserId = useRef(userId)
  latestUserId.current = userId
  // A status counts only for the user it was checked for, so another user never inherits it.
  const passkeyStatus = passkeyCheck && passkeyCheck.userId === userId ? passkeyCheck.status : null

  useEffect(() => {
    void supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      if (!session) setPasskeyCheck(null)
    })

    return () => subscription.unsubscribe()
  }, [])

  const checkPasskeys = useCallback(async (checkedUserId: string) => {
    const status = await loadPasskeyStatus()
    // The user changed while this lookup ran: its answer is about someone else.
    if (latestUserId.current !== checkedUserId) return
    if (status.kind === 'signed-out') setSession(null)
    setPasskeyCheck(status.kind === 'signed-out' ? null : { userId: checkedUserId, status })
  }, [])

  // Keyed on the user id, not the session object: auth-js sends a new session object on focus and
  // refresh, and those must not repeat the lookup (or flash the failure screen while offline).
  useEffect(() => {
    if (!userId) return
    void checkPasskeys(userId)
  }, [userId, checkPasskeys])

  async function retryPasskeyCheck(checkedUserId: string) {
    setPasskeyCheck(null)
    await checkPasskeys(checkedUserId)
  }

  function clearSession() {
    setSession(null)
    setPasskeyCheck(null)
  }

  async function signOutThisDevice() {
    await supabase.auth.signOut({ scope: 'local' })
    clearSession()
  }

  if (loading || (session && passkeyStatus === null)) return null

  if (session && passkeyStatus?.kind === 'unavailable') {
    return <PasskeyCheckFailed onRetry={() => void retryPasskeyCheck(session.user.id)} onSignOut={() => void signOutThisDevice()} />
  }

  if (session && passkeyStatus?.kind === 'count' && passkeyStatus.count === 0) {
    return <PasskeyGate onEnrolled={() => void checkPasskeys(session.user.id)} onSignedOut={clearSession} />
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/signin" element={<SignIn />} />
        <Route path="*" element={<Navigate to="/signin" replace />} />
      </Routes>
    )
  }

  return (
    <Routes>
      <Route path="/signin" element={<Navigate to="/" replace />} />
      <Route element={<ShellLayout session={session} theme={theme} />}>
        <Route path="/" element={<Home session={session} />} />
        <Route path="/profile" element={<Profile session={session} />} />
        <Route path="/settings" element={<SettingsRoute />} />
        <Route path="/settings/passkeys" element={<Passkeys />} />
        {moduleRoutes(MOUNTED_MODULES, session)}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
