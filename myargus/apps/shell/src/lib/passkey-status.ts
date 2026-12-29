import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { supabase } from './supabase'

export type PasskeyStatus =
  | { kind: 'count'; count: number }
  | { kind: 'signed-out' }
  | { kind: 'unavailable' }

// A failed lookup is never "zero passkeys": that would send a dead session to enrolment.
// An auth failure gets one session refresh; if the refresh is rejected the session is dead and
// is cleared on this device only. A network failure or a lookup that keeps failing is
// 'unavailable', so the visitor can retry or sign out.
export async function loadPasskeyStatus(): Promise<PasskeyStatus> {
  const first = await supabase.auth.passkey.list()
  if (!first.error) return { kind: 'count', count: first.data?.length ?? 0 }

  const refreshed = await supabase.auth.refreshSession()
  if (refreshed.error) {
    if (isAuthRetryableFetchError(refreshed.error)) return { kind: 'unavailable' }
    await supabase.auth.signOut({ scope: 'local' })
    return { kind: 'signed-out' }
  }

  const retry = await supabase.auth.passkey.list()
  if (retry.error) return { kind: 'unavailable' }
  return { kind: 'count', count: retry.data?.length ?? 0 }
}
