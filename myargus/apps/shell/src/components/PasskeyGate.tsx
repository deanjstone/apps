import { useState } from 'react'
import { isAuthSessionMissingError } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

interface PasskeyGateProps {
  onEnrolled: () => void
  onSignedOut: () => void
}

const SESSION_ENDED_MESSAGE = 'Your session has ended. Sign out, then sign in again.'

export default function PasskeyGate({ onEnrolled, onSignedOut }: PasskeyGateProps) {
  const [enrolling, setEnrolling] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleEnroll() {
    setEnrolling(true)
    setError(null)
    const { error } = await supabase.auth.registerPasskey()
    if (error) {
      setError(isAuthSessionMissingError(error) ? SESSION_ENDED_MESSAGE : error.message)
      setEnrolling(false)
    } else {
      setEnrolling(false)
      onEnrolled()
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut({ scope: 'local' })
    onSignedOut()
  }

  return (
    <div className="min-h-app flex items-center justify-center bg-background">
      <div className="w-full max-w-sm space-y-8 px-6">
        <div className="text-center">
          <h1 className="text-3xl font-bold text-foreground tracking-tight">myargus</h1>
          <p className="mt-2 text-sm text-muted-foreground">One last step before you continue</p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Set up a passkey</CardTitle>
            <CardDescription>
              Passkeys let you sign in with Face ID, Touch ID, or Windows Hello — no password or email link needed.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <Button size="lg" onClick={handleEnroll} disabled={enrolling} className="w-full">
              {enrolling ? 'Follow the prompt on your device…' : 'Set up passkey'}
            </Button>

            <Button size="lg" variant="outline" onClick={handleSignOut} className="w-full">
              Sign out
            </Button>

            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>

        <p className="text-xs text-muted-foreground text-center">
          You can manage your passkeys later under Settings.
        </p>
      </div>
    </div>
  )
}
