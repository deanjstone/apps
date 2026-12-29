import { supabase } from '@/lib/supabase'

export type PauseReason = 'user' | 'auto-failure'

export interface LiveNote {
  id: string
  title: string
  objective: string
  body: string
  intervalMinutes: number
  isActive: boolean
  lastRunAt: string | null
  consecutiveFailures: number
  lastError: string | null
  lastErrorAt: string | null
  pauseReason: PauseReason | null
  createdAt: string
  updatedAt: string
}

export interface NewLiveNote {
  title: string
  objective: string
  intervalMinutes: number
}

export type LiveNoteEdit = Partial<NewLiveNote>

interface LiveNoteRow {
  id: string
  title: string
  objective: string
  body: string
  interval_minutes: number
  last_run_at: string | null
  is_active: boolean
  consecutive_failures: number
  last_error: string | null
  last_error_at: string | null
  pause_reason: PauseReason | null
  created_at: string
  updated_at: string
}

const TABLE = 'knowledge_live_notes'

function toLiveNote(row: LiveNoteRow): LiveNote {
  return {
    id: row.id,
    title: row.title,
    objective: row.objective,
    body: row.body,
    intervalMinutes: row.interval_minutes,
    lastRunAt: row.last_run_at,
    isActive: row.is_active,
    consecutiveFailures: row.consecutive_failures,
    lastError: row.last_error,
    lastErrorAt: row.last_error_at,
    pauseReason: row.pause_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toRowPatch(edit: LiveNoteEdit): Partial<Pick<LiveNoteRow, 'title' | 'objective' | 'interval_minutes'>> {
  const patch: Partial<Pick<LiveNoteRow, 'title' | 'objective' | 'interval_minutes'>> = {}
  if (edit.title !== undefined) patch.title = edit.title
  if (edit.objective !== undefined) patch.objective = edit.objective
  if (edit.intervalMinutes !== undefined) patch.interval_minutes = edit.intervalMinutes
  return patch
}

async function updateRow(id: string, patch: Partial<LiveNoteRow>): Promise<LiveNote> {
  const { data, error } = await supabase.from(TABLE).update(patch).eq('id', id).select('*').single()
  if (error) throw new Error(error.message)
  return toLiveNote(data as LiveNoteRow)
}

export async function listLiveNotes(): Promise<LiveNote[]> {
  const { data, error } = await supabase.from(TABLE).select('*').order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return ((data ?? []) as LiveNoteRow[]).map(toLiveNote)
}

/** Null when the note does not exist or belongs to someone else (RLS hides it). */
export async function getLiveNote(id: string): Promise<LiveNote | null> {
  const { data, error } = await supabase.from(TABLE).select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toLiveNote(data as LiveNoteRow) : null
}

export async function createLiveNote(note: NewLiveNote): Promise<LiveNote> {
  const { data, error } = await supabase
    .from(TABLE)
    .insert({ title: note.title, objective: note.objective, interval_minutes: note.intervalMinutes })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return toLiveNote(data as LiveNoteRow)
}

export function updateLiveNote(id: string, edit: LiveNoteEdit): Promise<LiveNote> {
  return updateRow(id, toRowPatch(edit))
}

export function pauseLiveNote(id: string): Promise<LiveNote> {
  return updateRow(id, { is_active: false, pause_reason: 'user' })
}

/** Resume clears the failure streak; only the next run clears lastError. */
export function resumeLiveNote(id: string): Promise<LiveNote> {
  return updateRow(id, { is_active: true, pause_reason: null, consecutive_failures: 0 })
}

export async function deleteLiveNote(id: string): Promise<void> {
  const { error } = await supabase.from(TABLE).delete().eq('id', id)
  if (error) throw new Error(error.message)
}
