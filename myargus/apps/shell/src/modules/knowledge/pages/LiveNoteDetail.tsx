import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { NotebookTextIcon } from 'lucide-react'
import { EmptyPage } from '@/components/empty-page'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  CadenceSelect,
  ErrorPanel,
  NoteBody,
  RunMeta,
  RunNowButton,
  StatusBadge,
} from '../components/LiveNoteParts'
import {
  deleteLiveNote,
  getLiveNote,
  pauseLiveNote,
  resumeLiveNote,
  updateLiveNote,
  type LiveNote,
} from '../lib/live-notes'
import { useModuleHref } from '../lib/module-base'

function EditForm({ note, onSaved, onCancel }: { note: LiveNote; onSaved: (note: LiveNote) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(note.title)
  const [objective, setObjective] = useState(note.objective)
  const [intervalMinutes, setIntervalMinutes] = useState(note.intervalMinutes)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const ready = title.trim() !== '' && objective.trim() !== ''

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!ready) return
    setSaving(true)
    setError(null)
    try {
      onSaved(await updateLiveNote(note.id, { title: title.trim(), objective: objective.trim(), intervalMinutes }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the note')
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor="edit-note-title" className="text-2xs font-medium text-muted-foreground">Title</label>
        <Input id="edit-note-title" value={title} onChange={(event) => setTitle(event.target.value)} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="edit-note-objective" className="text-2xs font-medium text-muted-foreground">Objective</label>
        <Textarea id="edit-note-objective" value={objective} onChange={(event) => setObjective(event.target.value)} />
      </div>
      <div className="flex items-center gap-3">
        <label htmlFor="edit-note-cadence" className="text-2xs font-medium text-muted-foreground">Cadence</label>
        <CadenceSelect id="edit-note-cadence" value={intervalMinutes} onChange={setIntervalMinutes} />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ready || saving}>Save</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

export default function LiveNoteDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const href = useModuleHref()
  const [note, setNote] = useState<LiveNote | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    let cancelled = false
    getLiveNote(id)
      .then((loaded) => { if (!cancelled) setNote(loaded) })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load the note') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [id])

  const act = async (work: () => Promise<void>) => {
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work')
    }
  }

  if (loading) return null

  if (!note) {
    return (
      <EmptyPage
        icon={<NotebookTextIcon />}
        title={error ?? 'Note not found.'}
        className={error ? 'text-destructive' : undefined}
      />
    )
  }

  const reload = () => {
    getLiveNote(note.id)
      .then(setNote)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not reload the note'))
  }

  const togglePause = () =>
    act(async () => setNote(await (note.isActive ? pauseLiveNote(note.id) : resumeLiveNote(note.id))))

  const remove = () => {
    if (!window.confirm(`Delete "${note.title}"?`)) return Promise.resolve()
    return act(async () => {
      await deleteLiveNote(note.id)
      void navigate(href('/live-notes'))
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title={note.title} />
      <div className="flex flex-col gap-4">
        {error && <p className="text-sm text-destructive">{error}</p>}
        <ErrorPanel note={note} />
        {editing ? (
          <EditForm
            note={note}
            onSaved={(saved) => { setNote(saved); setEditing(false) }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <section>
            <h2 className="mb-1 text-2xs font-medium uppercase tracking-wide text-muted-foreground">Objective</h2>
            <p className="text-sm">{note.objective}</p>
          </section>
        )}
        <section>
          <h2 className="mb-1 text-2xs font-medium uppercase tracking-wide text-muted-foreground">Last run</h2>
          <div className="flex items-center gap-2"><StatusBadge note={note} /><RunMeta note={note} /></div>
        </section>
        <section>
          <h2 className="mb-1 text-2xs font-medium uppercase tracking-wide text-muted-foreground">Body</h2>
          <div className="rounded-lg bg-muted/40 p-3"><NoteBody note={note} /></div>
        </section>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void togglePause()}>{note.isActive ? 'Pause' : 'Resume'}</Button>
          <RunNowButton noteId={note.id} onDone={reload} />
          {!editing && <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Edit</Button>}
          <Button size="sm" variant="destructive" onClick={() => void remove()}>Delete</Button>
        </div>
      </div>
    </div>
  )
}
