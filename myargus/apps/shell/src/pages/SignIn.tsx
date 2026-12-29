import { useState } from 'react'
import { StatusStrip } from '@/components/status-strip'
import { supabase } from '../lib/supabase'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'

type Mode = 'idle' | 'magic-link-form' | 'magic-link-sent'

export default function SignIn() {
  const [passkeyLoading, setPasskeyLoading] = useState(false)
  const [passkeyError, setPasskeyError] = useState<string | null>(null)

  const [mode, setMode] = useState<Mode>('idle')
  const [email, setEmail] = useState('')
  const [emailLoading, setEmailLoading] = useState(false)
  const [emailError, setEmailError] = useState<string | null>(null)

  async function handlePasskeySignIn() {
    setPasskeyLoading(true)
    setPasskeyError(null)
    try {
      const { error } = await supabase.auth.signInWithPasskey()
      if (error) setPasskeyError(error.message)
    } catch (err) {
      setPasskeyError(err instanceof Error ? err.message : 'Sign in failed')
    } finally {
      setPasskeyLoading(false)
    }
  }

  async function handleMagicLink(e: React.FormEvent) {
    e.preventDefault()
    setEmailLoading(true)
    setEmailError(null)
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false },
    })
    if (error) {
      setEmailError(error.message)
    } else {
      setMode('magic-link-sent')
    }
    setEmailLoading(false)
  }

  return (
    <div className="min-h-app flex items-center justify-center bg-background">
      <StatusStrip />
      <div className="w-full max-w-sm space-y-8 px-6">
        <div className="text-center">
          <h1 className="text-3xl font-bold text-foreground tracking-tight">myargus</h1>
          <p className="mt-2 text-sm text-muted-foreground">Personal operating system</p>
        </div>

        <div className="space-y-4">
          {/* Primary: passkey */}
          <Button
            size="lg"
            onClick={handlePasskeySignIn}
            disabled={passkeyLoading}
            className="w-full"
          >
            {passkeyLoading ? 'Authenticating…' : 'Sign in with passkey'}
          </Button>

          {passkeyError && (
            <p className="text-sm text-destructive text-center">{passkeyError}</p>
          )}

          {/* Divider */}
          <div className="flex items-center gap-3">
            <Separator className="flex-1" />
            <span className="text-xs text-muted-foreground">or</span>
            <Separator className="flex-1" />
          </div>

          {/* Fallback: magic link */}
          {mode === 'idle' && (
            <Button
              variant="outline"
              size="lg"
              onClick={() => setMode('magic-link-form')}
              className="w-full"
            >
              Sign in with email link
            </Button>
          )}

          {mode === 'magic-link-form' && (
            <form onSubmit={handleMagicLink} className="space-y-3">
              <Input
                autoFocus
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              {emailError && (
                <p className="text-sm text-destructive">{emailError}</p>
              )}
              <div className="flex gap-3">
                <Button type="submit" size="lg" disabled={emailLoading} className="flex-1">
                  {emailLoading ? 'Sending…' : 'Send link'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  onClick={() => { setMode('idle'); setEmail(''); setEmailError(null) }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {mode === 'magic-link-sent' && (
            <Card size="sm">
              <CardContent className="text-center space-y-1">
                <p className="text-sm text-card-foreground font-medium">Check your email</p>
                <p className="text-xs text-muted-foreground">A sign-in link was sent to {email}</p>
                <Button
                  variant="link"
                  size="xs"
                  onClick={() => { setMode('idle'); setEmail('') }}
                  className="mt-2 text-muted-foreground"
                >
                  Start over
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

        <p className="text-xs text-muted-foreground text-center">
          Uses device passkey (Face ID, Touch ID, Windows Hello)
        </p>
      </div>
    </div>
  )
}
