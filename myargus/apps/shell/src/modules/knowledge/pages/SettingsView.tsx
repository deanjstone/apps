import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { sync, getLastSync } from '../lib/sync'
import { useModuleHref } from '../lib/module-base'
import {
  EMBED_MODELS,
  getEmbedModel,
  setEmbedModel,
  getSimilarityThreshold,
  setSimilarityThreshold,
  getMemoryMcpConfig,
  getMemoryMcpUrl,
  setMemoryMcpUrl,
  hasMemoryMcpToken,
  setMemoryMcpToken,
} from '../lib/settings'
import { syncMemoryNodes } from '../lib/memory-sync'
import { db } from '../lib/db-client'
import { clearAllIDB } from '../lib/idb'
import { invalidateEmbeddingCache } from '../lib/search'
import { downloadOkfBundle } from '../lib/okf-export'
import { AppearanceSection, SettingsPage, SettingsSection } from '@/components/settings-page'
import { useFontPreference } from '@/hooks/use-font-preference'
import type { useThemePreference } from '@/hooks/use-theme-preference'
import { mcpUrl } from '@/lib/links'
import { themeCookieDomain } from '@/lib/theme-domain'
import { ALL_THEMES } from '@/lib/theme-preference'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

// The shell's one theme choice, handed down through the outlet (the module layout passes it on).
type ThemeControls = ReturnType<typeof useThemePreference>

interface Props {
  session: Session
}

export default function SettingsView({ session }: Props) {
  const theme = useOutletContext<ThemeControls>()
  const href = useModuleHref()
  const font = useFontPreference({ cookieDomain: themeCookieDomain(window.location.hostname) })
  const [lastSync, setLastSync] = useState<string | null>(getLastSync)
  const [syncing, setSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [syncDone, setSyncDone] = useState(false)

  const [model, setModel] = useState(getEmbedModel)
  const [threshold, setThreshold] = useState(getSimilarityThreshold)
  const [thresholdSaved, setThresholdSaved] = useState(false)

  const [clearing, setClearing] = useState(false)
  const [clearConfirm, setClearConfirm] = useState(false)
  const [clearError, setClearError] = useState<string | null>(null)

  const [memoryUrl, setMemoryUrl] = useState(getMemoryMcpUrl)
  const [memoryToken, setMemoryToken] = useState('')
  const [memoryConfigured, setMemoryConfigured] = useState(() => getMemoryMcpConfig() !== null)
  const [memorySyncing, setMemorySyncing] = useState(false)
  const [memoryStatus, setMemoryStatus] = useState<string | null>(null)
  const [memoryError, setMemoryError] = useState<string | null>(null)

  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exportDone, setExportDone] = useState(false)

  const handleSync = useCallback(async () => {
    setSyncing(true)
    setSyncError(null)
    setSyncDone(false)
    try {
      await sync(session)
      setLastSync(getLastSync())
      setSyncDone(true)
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Sync failed')
    } finally {
      setSyncing(false)
    }
  }, [session])

  useEffect(() => {
    if (!syncDone) return
    const t = setTimeout(() => setSyncDone(false), 3000)
    return () => clearTimeout(t)
  }, [syncDone])

  const handleModelSave = () => {
    setEmbedModel(model)
    window.location.reload()
  }

  const handleThresholdChange = (val: number) => {
    setThreshold(val)
    setSimilarityThreshold(val)
    setThresholdSaved(true)
  }

  useEffect(() => {
    if (!thresholdSaved) return
    const t = setTimeout(() => setThresholdSaved(false), 1500)
    return () => clearTimeout(t)
  }, [thresholdSaved])

  const handleClearIndex = async () => {
    setClearing(true)
    setClearError(null)
    try {
      await db.clearAll()
      await clearAllIDB()
      invalidateEmbeddingCache()
      setClearConfirm(false)
      window.location.href = href('/')
    } catch (err) {
      setClearError(err instanceof Error ? err.message : 'Clear failed')
      setClearing(false)
    }
  }

  const handleMemorySave = () => {
    setMemoryMcpUrl(memoryUrl)
    if (memoryToken) setMemoryMcpToken(memoryToken)
    setMemoryToken('')
    setMemoryConfigured(getMemoryMcpConfig() !== null)
    setMemoryStatus('Saved')
    setMemoryError(null)
  }

  const handleMemoryForget = () => {
    setMemoryMcpToken('')
    setMemoryConfigured(false)
    setMemoryStatus('Token removed from this device')
  }

  const handleMemorySync = async () => {
    setMemorySyncing(true)
    setMemoryError(null)
    setMemoryStatus(null)
    try {
      const { indexed, skipped, removed } = await syncMemoryNodes()
      setMemoryStatus(`${indexed} indexed, ${skipped} unchanged, ${removed} removed`)
    } catch (err) {
      setMemoryError(err instanceof Error ? err.message : 'Memory sync failed')
    } finally {
      setMemorySyncing(false)
    }
  }

  const handleExport = async () => {
    setExporting(true)
    setExportError(null)
    setExportDone(false)
    try {
      await downloadOkfBundle()
      setExportDone(true)
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => {
    if (!exportDone) return
    const t = setTimeout(() => setExportDone(false), 3000)
    return () => clearTimeout(t)
  }, [exportDone])

  const modelChanged = model !== getEmbedModel()

  return (
    <SettingsPage description="How knowledge looks on this device, what it syncs and which model it embeds with.">
      <AppearanceSection
        preference={theme.preference}
        onThemeChange={theme.setTheme}
        onModeChange={theme.setMode}
        themes={ALL_THEMES}
        font={font.font}
        onFontChange={font.setFont}
      />

      <SettingsSection title="Sync">
        <Card>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm text-card-foreground">Supabase sync</p>
                <p className="text-2xs text-muted-foreground mt-0.5">
                  {lastSync
                    ? `Last synced ${new Date(lastSync).toLocaleString()}`
                    : 'Never synced'}
                </p>
              </div>
              <Button
                size="sm"
                onClick={handleSync}
                disabled={syncing || !navigator.onLine}
                className="shrink-0"
              >
                {syncing ? 'Syncing…' : 'Sync now'}
              </Button>
            </div>
            {syncDone && <p className="text-2xs text-primary">Sync complete</p>}
            {syncError && <p className="text-2xs text-destructive">{syncError}</p>}
          </CardContent>
        </Card>
      </SettingsSection>

      <SettingsSection title="Memory">
        <Card>
          <CardContent className="space-y-3">
            <div>
              <p className="text-sm text-card-foreground">agent-memory graph nodes</p>
              <p className="text-2xs text-muted-foreground mt-0.5">
                Pulls memories from agent-memory into the graph. They stay on this device and are never synced to Supabase.
                The token is stored in this browser only.
              </p>
            </div>
            <Input
              type="url"
              placeholder={new URL(mcpUrl('memory')).origin}
              value={memoryUrl}
              onChange={e => setMemoryUrl(e.target.value)}
              aria-label="agent-memory URL"
            />
            <Input
              type="password"
              autoComplete="off"
              placeholder={hasMemoryMcpToken() ? 'Token saved — enter a new one to replace it' : 'agent-memory auth token'}
              value={memoryToken}
              onChange={e => setMemoryToken(e.target.value)}
              aria-label="agent-memory auth token"
            />
            <div className="flex items-center gap-3">
              <Button size="sm" variant="ghost" onClick={handleMemorySave}>Save</Button>
              {hasMemoryMcpToken() && (
                <Button size="sm" variant="ghost" onClick={handleMemoryForget} className="text-muted-foreground hover:text-foreground">
                  Remove token
                </Button>
              )}
              <Button
                size="sm"
                onClick={handleMemorySync}
                disabled={!memoryConfigured || memorySyncing || !navigator.onLine}
                className="ml-auto"
              >
                {memorySyncing ? 'Syncing…' : 'Sync memory'}
              </Button>
            </div>
            {!memoryConfigured && <p className="text-2xs text-muted-foreground/70">Disabled until a URL and token are set.</p>}
            {memoryStatus && <p className="text-2xs text-primary">{memoryStatus}</p>}
            {memoryError && <p className="text-2xs text-destructive">{memoryError}</p>}
          </CardContent>
        </Card>
      </SettingsSection>

      <SettingsSection title="Embed model">
        <Card>
          <CardContent className="space-y-3">
            <p className="text-2xs text-muted-foreground">
              Changing the model requires re-ingesting all files. Existing embeddings are not cleared: use Clear index below before re-ingesting.
            </p>
            <div className="space-y-2">
              {EMBED_MODELS.map(m => (
                <label key={m.value} className="flex items-center gap-3 cursor-pointer group">
                  <input
                    type="radio"
                    name="embedModel"
                    value={m.value}
                    checked={model === m.value}
                    onChange={() => setModel(m.value)}
                    className="accent-primary"
                  />
                  <span className="text-sm text-muted-foreground group-hover:text-foreground transition-colors">
                    {m.label}
                  </span>
                </label>
              ))}
            </div>
            {model !== getEmbedModel() && (
              <Button size="sm" onClick={handleModelSave}>
                Apply and reload
              </Button>
            )}
            {!modelChanged && (
              <p className="text-2xs text-muted-foreground/70">Current model will be used for all new embeddings.</p>
            )}
          </CardContent>
        </Card>
      </SettingsSection>

      <SettingsSection title="Search">
        <Card>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-card-foreground">Similarity threshold</p>
                <p className="text-2xs text-muted-foreground mt-0.5">
                  Results below this score are filtered out
                </p>
              </div>
              <span className="text-sm text-primary tabular-nums w-10 text-right">
                {threshold.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={threshold}
              onChange={e => handleThresholdChange(parseFloat(e.target.value))}
              className="w-full accent-primary"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground/60">
              <span>0.0 — include all</span>
              <span>1.0 — exact only</span>
            </div>
            {thresholdSaved && <p className="text-2xs text-primary">Saved</p>}
          </CardContent>
        </Card>
      </SettingsSection>

      <SettingsSection title="Index">
        <Card>
          <CardContent className="space-y-3">
            <p className="text-sm text-card-foreground">Clear index</p>
            <p className="text-2xs text-muted-foreground">
              Permanently deletes all indexed chats, chunks, graph edges, entities, and clusters.
              You will need to re-ingest your export files.
            </p>
            {clearError && <p className="text-2xs text-destructive">{clearError}</p>}
            {!clearConfirm ? (
              <Button size="sm" variant="destructive" onClick={() => setClearConfirm(true)}>
                Clear all data
              </Button>
            ) : (
              <div className="flex items-center gap-3">
                <p className="text-2xs text-destructive">Are you sure? This cannot be undone.</p>
                <Button size="sm" variant="destructive" onClick={handleClearIndex} disabled={clearing}>
                  {clearing ? 'Clearing…' : 'Yes, clear'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setClearConfirm(false)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </SettingsSection>

      <SettingsSection title="Export">
        <Card>
          <CardContent className="space-y-3">
            <p className="text-sm text-card-foreground">OKF bundle</p>
            <p className="text-2xs text-muted-foreground">
              Export your knowledge graph as an Open Knowledge Format ZIP — entities, chats, and clusters as interlinked markdown files, readable by AI agents via mcp-memory.
            </p>
            {exportError && <p className="text-2xs text-destructive">{exportError}</p>}
            {exportDone && <p className="text-2xs text-primary">Download started</p>}
            <Button size="sm" onClick={handleExport} disabled={exporting}>
              {exporting ? 'Building…' : 'Download OKF bundle'}
            </Button>
          </CardContent>
        </Card>
      </SettingsSection>

      <SettingsSection title="Account">
        <Card>
          <CardContent>
            <p className="text-2xs text-muted-foreground">{session.user.email ?? session.user.id}</p>
          </CardContent>
        </Card>
      </SettingsSection>
    </SettingsPage>
  )
}
