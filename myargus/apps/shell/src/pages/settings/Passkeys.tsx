import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'
import { Skeleton } from '@/components/ui/skeleton'

interface Passkey {
  id: string
  friendly_name?: string
  created_at: string
  last_used_at?: string
}

/** Added/last-used dates — the only thing telling apart passkeys with no friendly_name. */
function passkeyDates(passkey: Passkey) {
  const added = `Added ${new Date(passkey.created_at).toLocaleDateString()}`
  return passkey.last_used_at
    ? `${added} · Last used ${new Date(passkey.last_used_at).toLocaleDateString()}`
    : added
}

export default function Passkeys() {
  const [passkeys, setPasskeys] = useState<Passkey[]>([])
  const [loading, setLoading] = useState(true)
  const [enrolling, setEnrolling] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  // Kept after the dialog closes so its content doesn't blank mid-animation.
  const [pendingRemoval, setPendingRemoval] = useState<{ passkey: Passkey; isLast: boolean } | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  async function loadPasskeys() {
    const { data, error } = await supabase.auth.passkey.list()
    if (error) {
      setError(error.message)
    } else {
      setPasskeys(data ?? [])
    }
    setLoading(false)
  }

  useEffect(() => {
    void loadPasskeys()
  }, [])

  async function handleEnroll() {
    setEnrolling(true)
    setError(null)
    setSuccess(null)
    const { data, error } = await supabase.auth.registerPasskey()
    if (error) {
      setError(error.message)
    } else {
      setSuccess(`Passkey registered${data?.friendly_name ? `: ${data.friendly_name}` : ''}`)
      await loadPasskeys()
    }
    setEnrolling(false)
  }

  async function handleDelete(passkeyId: string) {
    setDeletingId(passkeyId)
    setError(null)
    setSuccess(null)
    const { error } = await supabase.auth.passkey.delete({ passkeyId })
    if (error) {
      setError(error.message)
    } else {
      setPasskeys((prev) => prev.filter((p) => p.id !== passkeyId))
    }
    setDeletingId(null)
  }

  function requestRemoval(passkey: Passkey) {
    setPendingRemoval({ passkey, isLast: passkeys.length === 1 })
    setConfirmOpen(true)
  }

  function confirmRemoval() {
    if (!pendingRemoval) return
    setConfirmOpen(false)
    void handleDelete(pendingRemoval.passkey.id)
  }

  const removingLast = pendingRemoval?.isLast ?? false

  return (
    <div className="max-w-2xl space-y-8">
      <PageHeader title="Passkeys" description="Sign in with Face ID, Touch ID, or a hardware security key." />

      {error && (
        <p className="text-sm text-destructive rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3">
          {error}
        </p>
      )}
      {success && (
        <p className="text-sm rounded-lg border border-chart-2/40 bg-chart-2/10 px-4 py-3">
          {success}
        </p>
      )}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-[68px] w-full rounded-xl" />
          <Skeleton className="h-[68px] w-full rounded-xl" />
        </div>
      ) : passkeys.length === 0 ? (
        <p className="text-sm text-muted-foreground">No passkeys registered.</p>
      ) : (
        <CardList>
          <CardListGroup heading="Your passkeys" count={passkeys.length}>
            {passkeys.map((passkey) => (
              <CardListItem
                key={passkey.id}
                title={passkey.friendly_name ?? 'Passkey'}
                branch={passkeyDates(passkey)}
                time={
                  <Button
                    variant="destructive"
                    size="xs"
                    onClick={() => requestRemoval(passkey)}
                    disabled={deletingId === passkey.id}
                  >
                    {deletingId === passkey.id ? 'Removing…' : 'Remove'}
                  </Button>
                }
              />
            ))}
          </CardListGroup>
        </CardList>
      )}

      <Button size="lg" onClick={handleEnroll} disabled={enrolling}>
        {enrolling ? 'Follow the prompt…' : 'Add passkey'}
      </Button>

      <AlertDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {removingLast ? 'Remove your last passkey?' : 'Remove passkey?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingRemoval && (
                <>
                  <span className="font-medium text-foreground">
                    {pendingRemoval.passkey.friendly_name ?? 'Passkey'}
                  </span>{' '}
                  ({passkeyDates(pendingRemoval.passkey).toLowerCase()}) will be removed from your
                  account. The device it lives on won’t be able to sign in with it.
                </>
              )}
            </AlertDialogDescription>
            {removingLast && (
              <p className="text-sm text-destructive rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-left">
                It’s the only passkey on this account. Until you add another, you’ll sign in
                with a magic link sent to your email.
              </p>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmRemoval}>
              Remove passkey
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
