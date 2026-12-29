import { useEffect, useState, type FormEvent } from 'react'
import { NotebookTextIcon, PauseIcon, PlayIcon, Trash2Icon } from 'lucide-react'
import { EmptyPage } from '@/components/empty-page'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { CadenceSelect, RunMeta, StatusBadge } from '../components/LiveNoteParts'
import {
  createLiveNote,
  deleteLiveNote,
  listLiveNotes,
  pauseLiveNote,
  resumeLiveNote,
  type LiveNote,
} from '../lib/live-notes'
import { ModuleLink } from '../lib/module-base'
import { RUN_NOW_AVAILABLE, RUN_NOW_UNAVAILABLE_REASON, runLiveNoteNow } from '../lib/live-notes-run'
import { DEFAULT_CADENCE_MINUTES, deriveTitle } from '../lib/live-notes-status'

function CreateForm({ onCreated, onCancel }: { onCreated: (note: LiveNote) => void; onCancel: () => void }) {
  const [objective, setObjective] = useState('')
  const [title, setTitle] = useState('')
  const [titleEdited, setTitleEdited] = useState(false)
  const [intervalMinutes, setIntervalMinutes] = useState(DEFAULT_CADENCE_MINUTES)
  const [runNow, setRunNow] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const changeObjective = (value: string) => {
    setObjective(value)
    if (!titleEdited) setTitle(deriveTitle(value))
  }

  const ready = title.trim() !== '' && objective.trim() !== ''

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!ready) return
    setSaving(true)
    setError(null)
    try {
      const created = await createLiveNote({ title: title.trim(), objective: objective.trim(), intervalMinutes })
      if (runNow) await runLiveNoteNow(created.id).catch(() => { /* the note exists; its cadence still runs it */ })
      onCreated(created)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the note')
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3 rounded-xl p-4 ring-1 ring-foreground/10">
      <div className="flex flex-col gap-1">
        <label htmlFor="live-note-objective" className="text-2xs font-medium text-muted-foreground">Objective</label>
        <Textarea
          id="live-note-objective"
          placeholder="What should this note keep track of?"
          value={objective}
          onChange={(event) => changeObjective(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="live-note-title" className="text-2xs font-medium text-muted-foreground">Title</label>
        <Input
          id="live-note-title"
          value={title}
          onChange={(event) => { setTitle(event.target.value); setTitleEdited(true) }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="live-note-cadence" className="text-2xs font-medium text-muted-foreground">Cadence</label>
        <CadenceSelect id="live-note-cadence" value={intervalMinutes} onChange={setIntervalMinutes} />
        <label title={RUN_NOW_AVAILABLE ? undefined : RUN_NOW_UNAVAILABLE_REASON} className="flex items-center gap-1.5 text-sm">
          <Checkbox checked={runNow} disabled={!RUN_NOW_AVAILABLE} onCheckedChange={setRunNow} />
          Run now after creating
        </label>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ready || saving}>Create note</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

export default function LiveNotesPage() {
  const [notes, setNotes] = useState<LiveNote[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    let cancelled = false
    listLiveNotes()
      .then((loaded) => { if (!cancelled) setNotes(loaded) })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load live notes') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const act = async (work: () => Promise<void>) => {
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work')
    }
  }

  const replace = (updated: LiveNote) => setNotes((current) => current.map((note) => (note.id === updated.id ? updated : note)))

  const togglePause = (note: LiveNote) =>
    act(async () => replace(await (note.isActive ? pauseLiveNote(note.id) : resumeLiveNote(note.id))))

  const remove = (note: LiveNote) => {
    if (!window.confirm(`Delete "${note.title}"?`)) return Promise.resolve()
    return act(async () => {
      await deleteLiveNote(note.id)
      setNotes((current) => current.filter((existing) => existing.id !== note.id))
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        title="Live notes"
        description={!loading ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}` : undefined}
        actions={<Button size="sm" onClick={() => setCreating((open) => !open)}>{creating ? 'Close' : 'New note'}</Button>}
      />

      {creating && (
        <CreateForm
          onCreated={(created) => { setNotes((current) => [created, ...current]); setCreating(false) }}
          onCancel={() => setCreating(false)}
        />
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      {!loading && notes.length === 0 && !error && !creating && (
        <EmptyPage
          icon={<NotebookTextIcon />}
          title="No live notes yet"
          description="A live note re-runs its objective against your knowledge graph on a schedule."
        />
      )}

      {notes.length > 0 && (
        <CardList>
          <CardListGroup heading="Live notes" count={notes.length}>
            {notes.map((note) => (
              <CardListItem
                key={note.id}
                className="relative"
                title={
                  <ModuleLink to={`/live-notes/${note.id}`} className="outline-none after:absolute after:inset-0">
                    {note.title}
                  </ModuleLink>
                }
                status={<StatusBadge note={note} />}
                branch={
                  <span className="flex min-w-0 gap-1">
                    <span className="shrink-0 font-sans"><RunMeta note={note} /></span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate font-sans" title={note.objective}>{note.objective}</span>
                  </span>
                }
                time={
                  <span className="relative z-10 flex gap-1.5">
                    <Button size="icon-sm" variant="outline" aria-label={note.isActive ? 'Pause' : 'Resume'} onClick={() => void togglePause(note)}>
                      {note.isActive ? <PauseIcon /> : <PlayIcon />}
                    </Button>
                    <Button size="icon-sm" variant="destructive" aria-label="Delete" onClick={() => void remove(note)}>
                      <Trash2Icon />
                    </Button>
                  </span>
                }
              />
            ))}
          </CardListGroup>
        </CardList>
      )}
    </div>
  )
}
