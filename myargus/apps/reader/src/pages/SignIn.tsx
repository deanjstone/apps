import { supabase } from '../lib/supabase'
import { Login } from '@/components/login'

// Both ways in stay: the device passkey, and an email link for an existing account only.
// Supabase reports failures as `error` values; the login block shows what a handler throws.
export default function SignIn() {
  async function handlePasskeySignIn() {
    const { error } = await supabase.auth.signInWithPasskey()
    if (error) throw new Error(error.message)
  }

  async function handleEmailLink(email: string) {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    })
    if (error) throw new Error(error.message)
  }

  return (
    <Login
      appName="Read"
      description="myargus read-later"
      onPasskeySignIn={handlePasskeySignIn}
      onEmailLink={handleEmailLink}
      footer="Passkeys use your device: Face ID, Touch ID or Windows Hello."
    />
  )
}
