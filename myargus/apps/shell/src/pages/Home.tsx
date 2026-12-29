import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { PageHeader } from '@/components/page-header'
import { AppTileGrid } from '@/components/app-tile-grid'
import { OTHER_APPS } from '../lib/apps'
import {
  addPendingRemoval,
  dedupeQuickLinks,
  readLocalQuickLinks,
  syncQuickLinks,
  writeLocalQuickLinks,
  type QuickLink,
} from '../lib/quick-links'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface HomeProps {
  session: Session
}

export default function Home({ session }: HomeProps) {
  const [quickLinks, setQuickLinks] = useState<QuickLink[]>(() => readLocalQuickLinks())
  const [offline, setOffline] = useState(() => !navigator.onLine)
  const [syncTick, setSyncTick] = useState(0)
  const [addingLink, setAddingLink] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const [newHref, setNewHref] = useState('')

  useEffect(() => {
    let cancelled = false

    async function sync() {
      if (!navigator.onLine) {
        setOffline(true)
        return
      }
      setOffline(false)
      const result = await syncQuickLinks(supabase, session.user.id)
      if (!cancelled) setQuickLinks(result.links)
    }

    void sync()
    const handleOnline = () => {
      setOffline(false)
      void sync()
    }
    const handleOffline = () => setOffline(true)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      cancelled = true
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [session.user.id, syncTick])

  function saveLocalLinks(links: QuickLink[]) {
    setQuickLinks(links)
    writeLocalQuickLinks(links)
    setSyncTick((tick) => tick + 1)
  }

  function handleAddLink(e: React.FormEvent) {
    e.preventDefault()
    const label = newLabel.trim()
    const href = newHref.trim()
    if (!label || !href) return
    if (!quickLinks.some((link) => link.href === href)) {
      saveLocalLinks(dedupeQuickLinks([...quickLinks, { id: crypto.randomUUID(), label, href }]))
    }
    setNewLabel('')
    setNewHref('')
    setAddingLink(false)
  }

  function handleRemoveLink(id: string) {
    addPendingRemoval(id)
    saveLocalLinks(quickLinks.filter((link) => link.id !== id))
  }

  return (
    <div className="space-y-8">
      <PageHeader title="Home" />

      {/* App launcher */}
      <section>
        <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-widest mb-4">Apps</h2>
        <AppTileGrid apps={OTHER_APPS} aria-label="Apps" />
      </section>

      {/* Quick links */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-widest">Quick links</h2>
          {!addingLink && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAddingLink(true)}
              className="h-auto p-0 text-xs text-muted-foreground hover:text-foreground hover:bg-transparent"
            >
              + Add
            </Button>
          )}
        </div>

        {offline && (
          <p role="status" className="text-xs text-muted-foreground mb-3">
            Offline — showing your last saved quick links.
          </p>
        )}

        {quickLinks.length === 0 && !addingLink && (
          <p className="text-sm text-muted-foreground/70">No quick links yet. Add shortcuts to frequently used pages.</p>
        )}

        {quickLinks.length > 0 && (
          <div className="space-y-2 mb-4">
            {quickLinks.map((link) => (
              <div key={link.id} className="flex items-center justify-between rounded-lg border border-border bg-card px-4 py-3">
                <a
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-card-foreground hover:text-primary transition-colors truncate"
                >
                  {link.label}
                </a>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRemoveLink(link.id)}
                  className="ml-4 flex-shrink-0 h-auto p-0 text-xs text-muted-foreground hover:text-destructive hover:bg-transparent"
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
        )}

        {addingLink && (
          <Card>
            <CardContent>
              <form onSubmit={handleAddLink} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="quick-link-label">Label</Label>
                  <Input
                    id="quick-link-label"
                    autoFocus
                    type="text"
                    placeholder="Label"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="quick-link-href">URL</Label>
                  <Input
                    id="quick-link-href"
                    type="url"
                    placeholder="https://…"
                    value={newHref}
                    onChange={(e) => setNewHref(e.target.value)}
                  />
                </div>
                <div className="flex gap-3">
                  <Button type="submit" size="sm">
                    Add
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => { setAddingLink(false); setNewLabel(''); setNewHref('') }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  )
}
