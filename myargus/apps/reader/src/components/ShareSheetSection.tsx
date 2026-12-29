import { useState } from 'react'
import { useApiTokens, type ApiToken } from '../hooks/useApiTokens'
import { SettingsSection } from '@/components/settings-page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

function formatDay(value: string): string {
  return new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

function TokenRow({ token, onRevoke }: { token: ApiToken; onRevoke: (id: string) => Promise<void> }) {
  const [revoking, setRevoking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function revoke() {
    setRevoking(true)
    setError(null)
    try {
      await onRevoke(token.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke the token')
    } finally {
      setRevoking(false)
    }
  }

  const revoked = token.revoked_at !== null

  return (
    <li className="flex flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <span className="truncate">{token.name}</span>
            {revoked ? (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">Revoked</span>
            ) : null}
          </p>
          <p className="text-xs text-muted-foreground">
            {token.last_used_at ? `Last used ${formatDay(token.last_used_at)}` : 'Never used'}
            {revoked && token.revoked_at ? ` · Revoked ${formatDay(token.revoked_at)}` : ''}
          </p>
        </div>
        {revoked ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={revoke}
            disabled={revoking}
            aria-label={`Revoke token ${token.name}`}
          >
            {revoking ? '…' : 'Revoke'}
          </Button>
        )}
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </li>
  )
}

// Mint, copy once and revoke the tokens an iOS Shortcut uses to save from the share
// sheet. The Shortcut itself is built from docs/reader/share-sheet.md.
export default function ShareSheetSection({ userId }: { userId: string }) {
  const { tokens, loading, error: loadError, createToken, revokeToken } = useApiTokens(userId)
  const [name, setName] = useState('iPhone')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [newToken, setNewToken] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    setCreating(true)
    setError(null)
    setCopied(false)
    try {
      const { token } = await createToken(trimmed)
      setNewToken(token)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the token')
    } finally {
      setCreating(false)
    }
  }

  async function copyToken() {
    if (!newToken) return
    try {
      await navigator.clipboard.writeText(newToken)
      setCopied(true)
    } catch {
      setError('Could not copy the token. Select it and copy it by hand.')
    }
  }

  return (
    <SettingsSection
      title="Share sheet"
      description="Save links from your phone with an iOS Shortcut. The Shortcut sends a URL to the reader and the article is saved for you."
    >
      <form onSubmit={handleCreate} className="flex gap-2">
        <Input
          type="text"
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Token name"
          aria-label="Token name"
          maxLength={42}
          className="flex-1"
        />
        <Button type="submit" disabled={creating || !name.trim()}>
          {creating ? '…' : 'Create token'}
        </Button>
      </form>

      {newToken ? (
        <div role="status" className="flex flex-col gap-2 rounded-md border border-primary/40 bg-muted/40 p-3">
          <p className="text-sm font-medium">Copy this token into the Shortcut now. It is shown only once.</p>
          <div className="flex gap-2">
            <Input
              readOnly
              value={newToken}
              aria-label="New save token"
              className="flex-1 font-mono text-base"
              onFocus={e => e.currentTarget.select()}
            />
            <Button type="button" variant="outline" onClick={copyToken}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>
      ) : null}

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {loadError ? <p role="alert" className="text-sm text-destructive">{loadError}</p> : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : tokens.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tokens yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {tokens.map(token => <TokenRow key={token.id} token={token} onRevoke={revokeToken} />)}
        </ul>
      )}

      <p className="text-sm text-muted-foreground">
        A token can only save a URL. Revoking one makes its Shortcut fail straight away.
      </p>
    </SettingsSection>
  )
}
