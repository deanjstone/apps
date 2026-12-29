import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { LiveNote } from '../lib/live-notes'
import { RUN_NOW_AVAILABLE, RUN_NOW_UNAVAILABLE_REASON, runLiveNoteNow } from '../lib/live-notes-run'
import {
  AUTO_PAUSE_AFTER,
  CADENCE_PRESETS,
  STATUS_VARIANT,
  STATUS_LABEL,
  cadenceLabel,
  friendlyError,
  noteStatus,
  relativeTime,
} from '../lib/live-notes-status'

export function StatusBadge({ note }: { note: LiveNote }) {
  const status = noteStatus(note)
  return (
    <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABEL[status]}</Badge>
  )
}

export function RunMeta({ note }: { note: LiveNote }) {
  return (
    <span className="text-2xs text-muted-foreground">
      {`${cadenceLabel(note.intervalMinutes)} · last run ${relativeTime(note.lastRunAt)}`}
    </span>
  )
}

export function ErrorPanel({ note }: { note: LiveNote }) {
  if (!note.lastError) return null
  const status = noteStatus(note)
  const heading =
    status === 'auto-paused'
      ? `Auto-paused after ${AUTO_PAUSE_AFTER} failed runs`
      : status === 'failing'
        ? `Last run failed (${note.consecutiveFailures} of ${AUTO_PAUSE_AFTER} before auto-pause)`
        : 'Earlier error, cleared by the next successful run'
  return (
    <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
      <p className="font-medium text-destructive">{heading}</p>
      <p className="mt-1">{friendlyError(note.lastError)}</p>
      <details className="mt-1">
        <summary className="cursor-pointer text-2xs text-muted-foreground">Show raw error</summary>
        <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-2xs text-foreground/80">{note.lastError}</pre>
      </details>
      <p className="mt-1 text-2xs text-muted-foreground">{relativeTime(note.lastErrorAt)}</p>
    </div>
  )
}

export function NoteBody({ note }: { note: LiveNote }) {
  if (!note.body) return <p className="text-sm italic text-muted-foreground">No body yet. It fills in after the first run.</p>
  return <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">{note.body}</pre>
}

/** `onDone` fires after every run, failed ones included: the engine records the outcome on the note. */
export function RunNowButton({ noteId, onDone }: { noteId: string; onDone?: () => void }) {
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setRunning(true)
    setError(null)
    try {
      await runLiveNoteNow(noteId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Run failed')
    } finally {
      setRunning(false)
      onDone?.()
    }
  }

  return (
    <>
      <span title={RUN_NOW_AVAILABLE ? undefined : RUN_NOW_UNAVAILABLE_REASON} className="inline-flex">
        <Button size="sm" variant="outline" disabled={!RUN_NOW_AVAILABLE || running} onClick={() => void run()}>
          Run now
        </Button>
      </span>
      {error && <span className="text-2xs text-destructive">{error}</span>}
    </>
  )
}

/** The presets, plus the note's own cadence when it is not one of them, so editing never silently changes it. */
export function CadenceSelect({ value, onChange, id }: { value: number; onChange: (minutes: number) => void; id: string }) {
  const isPreset = CADENCE_PRESETS.some((preset) => preset.minutes === value)
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
      className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
    >
      {CADENCE_PRESETS.map((preset) => (
        <option key={preset.minutes} value={preset.minutes}>{preset.label}</option>
      ))}
      {!isPreset && <option value={value}>{cadenceLabel(value)}</option>}
    </select>
  )
}
