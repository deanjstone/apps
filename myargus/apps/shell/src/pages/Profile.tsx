import { useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface ProfileProps {
  session: Session
}

export default function Profile({ session }: ProfileProps) {
  const currentName =
    (session.user.user_metadata?.display_name as string | undefined) ?? ''

  const [name, setName] = useState(currentName)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const createdAt = new Date(session.user.created_at).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    setSuccess(false)
    const { error } = await supabase.auth.updateUser({ data: { display_name: name.trim() } })
    if (error) {
      setError(error.message)
    } else {
      setSuccess(true)
    }
    setSaving(false)
  }

  return (
    <div className="max-w-2xl space-y-8">
      <PageHeader
        title="Profile"
        description={
          <>
            Account created {createdAt}
            {session.user.email && <> · {session.user.email}</>}
          </>
        }
      />

      <form onSubmit={handleSave} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="display-name">Display name</Label>
          <Input
            id="display-name"
            type="text"
            value={name}
            onChange={(e) => { setName(e.target.value); setSuccess(false) }}
            placeholder="Your name"
          />
        </div>

        {error && (
          <p className="text-sm text-destructive rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3">
            {error}
          </p>
        )}
        {success && (
          <p className="text-sm rounded-lg border border-chart-2/40 bg-chart-2/10 px-4 py-3">
            Display name updated.
          </p>
        )}

        <Button type="submit" size="lg" disabled={saving || name.trim() === currentName}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </form>

      <section className="space-y-3 border-t border-border pt-6">
        <h2 className="font-heading text-base font-semibold">Sign out</h2>
        <p className="text-sm text-muted-foreground">
          Sign out of myargus on this device. Your other devices stay signed in.
        </p>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => void supabase.auth.signOut({ scope: 'local' })}
        >
          Sign out
        </Button>
      </section>
    </div>
  )
}
