import { Login } from '@/components/login'
import { PASSKEYS_URL } from '@/lib/passkeys'
import { supabase } from '../lib/supabase'

// Stockade signs in on its own origin: a passkey, or email and password. The login block
// shows a thrown error's message, so a Supabase error result is thrown from here.
async function signInWithPasskey() {
  const { error } = await supabase.auth.signInWithPasskey()
  if (error) throw new Error(error.message)
}

async function signInWithPassword(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(error.message)
}

export default function Auth() {
  return (
    <Login
      appName="Stockade"
      description="Inventory"
      onPasskeySignIn={signInWithPasskey}
      onPassword={signInWithPassword}
      footer={
        <>
          Manage passkeys in{' '}
          <a href={PASSKEYS_URL} className="text-primary underline-offset-4 hover:underline">
            myargus settings
          </a>
        </>
      }
    />
  )
}
