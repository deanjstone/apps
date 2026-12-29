import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useLabels } from '../hooks/useLabels'
import { useTheme } from '../hooks/theme-context'
import { useFontPreference } from '@/hooks/use-font-preference'
import { themeCookieDomain } from '@/lib/theme-domain'
import { ALL_THEMES } from '@/lib/theme-preference'
import LabelBadge from '../components/LabelBadge'
import ShareSheetSection from '../components/ShareSheetSection'
import ReaderShell from '../components/ReaderShell'
import { AppearanceSection, SettingsPage, SettingsSection } from '@/components/settings-page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Session } from '@supabase/supabase-js'

const PRESET_COLORS = [
  '#6366f1', '#8b5cf6', '#ec4899', '#ef4444',
  '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6',
]

interface Props {
  session: Session
}

export default function SettingsView({ session }: Props) {
  const theme = useTheme()
  const font = useFontPreference({ cookieDomain: themeCookieDomain(window.location.hostname) })
  const { labels, loading, createLabel, deleteLabel } = useLabels()
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState(PRESET_COLORS[0])
  const [creating, setCreating] = useState(false)
  const [labelError, setLabelError] = useState<string | null>(null)

  async function handleCreateLabel(e: React.FormEvent) {
    e.preventDefault()
    if (!newName.trim()) return
    setCreating(true)
    setLabelError(null)
    try {
      await createLabel(newName.trim(), newColor, session.user.id)
      setNewName('')
    } catch (err) {
      setLabelError(err instanceof Error ? err.message : 'Failed to create label')
    } finally {
      setCreating(false)
    }
  }

  async function handleDeleteLabel(id: string) {
    setLabelError(null)
    try {
      await deleteLabel(id)
    } catch (err) {
      setLabelError(err instanceof Error ? err.message : 'Failed to remove label')
    }
  }

  return (
    <ReaderShell>
      <SettingsPage className="max-w-lg">
        <AppearanceSection
        preference={theme.preference}
        onThemeChange={theme.setTheme}
        onModeChange={theme.setMode}
        themes={ALL_THEMES}
        font={font.font}
        onFontChange={font.setFont}
      />

        <SettingsSection title="Labels" description="Colour-code your saved articles.">
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {labels.map(label => (
                <LabelBadge key={label.id} label={label} onRemove={() => handleDeleteLabel(label.id)} />
              ))}
              {labels.length === 0 && (
                <p className="text-sm text-muted-foreground">No labels yet</p>
              )}
            </div>
          )}

          <form onSubmit={handleCreateLabel} className="space-y-3">
            <div className="flex gap-2">
              <Input
                type="text"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="Label name"
                aria-label="Label name"
                maxLength={32}
                className="flex-1"
              />
              <Button type="submit" disabled={creating || !newName.trim()}>
                {creating ? '…' : 'Add'}
              </Button>
            </div>

            <div role="group" aria-label="Label colour" className="flex flex-wrap gap-2">
              {PRESET_COLORS.map(color => (
                <Button
                  key={color}
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Colour ${color}`}
                  aria-pressed={newColor === color}
                  onClick={() => setNewColor(color)}
                  className="size-6 rounded-full hover:bg-transparent dark:hover:bg-transparent pointer-coarse:-m-2.5"
                >
                  <span
                    className="size-6 rounded-full transition-transform group-hover/button:scale-110"
                    style={{
                      backgroundColor: color,
                      outline: newColor === color ? `2px solid ${color}` : 'none',
                      outlineOffset: '2px',
                    }}
                  />
                </Button>
              ))}
            </div>

            {labelError && <p role="alert" className="text-sm text-destructive">{labelError}</p>}
          </form>
        </SettingsSection>

        <ShareSheetSection userId={session.user.id} />

        <SettingsSection title="Account">
          <p className="text-sm text-muted-foreground">{session.user.email}</p>
          <Button variant="outline" className="self-start" onClick={() => supabase.auth.signOut()}>
            Sign out
          </Button>
        </SettingsSection>
      </SettingsPage>
    </ReaderShell>
  )
}
