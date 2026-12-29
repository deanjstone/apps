// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The Supabase client is the boundary: each test queues the result of the one
// query it expects and asserts the table, payload and filters the data layer sent.

type Result = { data: unknown; error: { message: string } | null }

const db = vi.hoisted(() => ({
  calls: [] as Array<{ method: string; args: unknown[] }>,
  tables: [] as string[],
  result: { data: null, error: null } as Result,
}))

vi.mock('@/lib/supabase', () => {
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'insert', 'update', 'delete', 'eq', 'order']) {
    builder[method] = (...args: unknown[]) => {
      db.calls.push({ method, args })
      return builder
    }
  }
  for (const method of ['single', 'maybeSingle']) {
    builder[method] = (...args: unknown[]) => {
      db.calls.push({ method, args })
      return Promise.resolve(db.result)
    }
  }
  builder.then = (resolve: (value: Result) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(db.result).then(resolve, reject)
  return {
    supabase: {
      from: (table: string) => {
        db.tables.push(table)
        return builder
      },
    },
  }
})

import {
  createLiveNote,
  deleteLiveNote,
  getLiveNote,
  listLiveNotes,
  pauseLiveNote,
  resumeLiveNote,
  updateLiveNote,
} from './live-notes'

const ROW = {
  id: 'n1',
  user_id: 'u1',
  title: 'Digest',
  objective: 'Summarise my week',
  body: '- one',
  interval_minutes: 1440,
  last_run_at: '2026-10-19T09:00:00Z',
  is_active: false,
  consecutive_failures: 3,
  last_error: 'timed out',
  last_error_at: '2026-10-19T10:00:00Z',
  pause_reason: 'auto-failure',
  created_at: '2026-10-01T00:00:00Z',
  updated_at: '2026-10-19T10:00:00Z',
}

const NOTE = {
  id: 'n1',
  title: 'Digest',
  objective: 'Summarise my week',
  body: '- one',
  intervalMinutes: 1440,
  lastRunAt: '2026-10-19T09:00:00Z',
  isActive: false,
  consecutiveFailures: 3,
  lastError: 'timed out',
  lastErrorAt: '2026-10-19T10:00:00Z',
  pauseReason: 'auto-failure',
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-19T10:00:00Z',
}

function callsTo(method: string) {
  return db.calls.filter((call) => call.method === method).map((call) => call.args)
}

beforeEach(() => {
  db.calls = []
  db.tables = []
  db.result = { data: null, error: null }
})

describe('listLiveNotes', () => {
  it('reads the live-notes table newest first and maps rows to notes', async () => {
    db.result = { data: [ROW], error: null }

    expect(await listLiveNotes()).toEqual([NOTE])
    expect(db.tables).toEqual(['knowledge_live_notes'])
    expect(callsTo('order')).toEqual([['created_at', { ascending: false }]])
  })

  it('returns an empty list when there are no rows', async () => {
    db.result = { data: [], error: null }

    expect(await listLiveNotes()).toEqual([])
  })

  it('throws the database error message', async () => {
    db.result = { data: null, error: { message: 'permission denied' } }

    await expect(listLiveNotes()).rejects.toThrow('permission denied')
  })
})

describe('getLiveNote', () => {
  it('reads one note by id', async () => {
    db.result = { data: ROW, error: null }

    expect(await getLiveNote('n1')).toEqual(NOTE)
    expect(callsTo('eq')).toEqual([['id', 'n1']])
  })

  it('returns null for a note that is not there, such as one owned by someone else', async () => {
    db.result = { data: null, error: null }

    expect(await getLiveNote('missing')).toBeNull()
  })

  it('throws the database error message', async () => {
    db.result = { data: null, error: { message: 'boom' } }

    await expect(getLiveNote('n1')).rejects.toThrow('boom')
  })
})

describe('createLiveNote', () => {
  it('inserts title, objective and cadence in snake case and returns the new note', async () => {
    db.result = { data: { ...ROW, is_active: true, pause_reason: null }, error: null }

    const created = await createLiveNote({ title: 'Digest', objective: 'Summarise my week', intervalMinutes: 1440 })

    expect(callsTo('insert')).toEqual([[{ title: 'Digest', objective: 'Summarise my week', interval_minutes: 1440 }]])
    expect(created.id).toBe('n1')
  })

  it('throws the database error message', async () => {
    db.result = { data: null, error: { message: 'new row violates row-level security policy' } }

    await expect(createLiveNote({ title: 't', objective: 'o', intervalMinutes: 60 })).rejects.toThrow(
      'new row violates row-level security policy',
    )
  })
})

describe('updateLiveNote', () => {
  it('sends only the fields given, in snake case', async () => {
    db.result = { data: ROW, error: null }

    await updateLiveNote('n1', { title: 'New title', intervalMinutes: 60 })

    expect(callsTo('update')).toEqual([[{ title: 'New title', interval_minutes: 60 }]])
    expect(callsTo('eq')).toEqual([['id', 'n1']])
  })

  it('throws the database error message', async () => {
    db.result = { data: null, error: { message: 'nope' } }

    await expect(updateLiveNote('n1', { title: 'x' })).rejects.toThrow('nope')
  })
})

describe('pauseLiveNote', () => {
  it('pauses by the owner: inactive with pause reason user', async () => {
    db.result = { data: ROW, error: null }

    await pauseLiveNote('n1')

    expect(callsTo('update')).toEqual([[{ is_active: false, pause_reason: 'user' }]])
    expect(callsTo('eq')).toEqual([['id', 'n1']])
  })
})

describe('resumeLiveNote', () => {
  it('reactivates the note and clears the pause reason and the failure streak', async () => {
    db.result = { data: { ...ROW, is_active: true, pause_reason: null, consecutive_failures: 0 }, error: null }

    const resumed = await resumeLiveNote('n1')

    expect(callsTo('update')).toEqual([[{ is_active: true, pause_reason: null, consecutive_failures: 0 }]])
    expect(callsTo('eq')).toEqual([['id', 'n1']])
    expect(resumed).toMatchObject({ isActive: true, pauseReason: null, consecutiveFailures: 0 })
  })

  it('keeps lastError, since only the next run clears it', async () => {
    db.result = { data: ROW, error: null }

    await resumeLiveNote('n1')

    expect(Object.keys((callsTo('update')[0][0] as object))).not.toContain('last_error')
  })
})

describe('deleteLiveNote', () => {
  it('deletes by id', async () => {
    await deleteLiveNote('n1')

    expect(callsTo('delete')).toHaveLength(1)
    expect(callsTo('eq')).toEqual([['id', 'n1']])
  })

  it('throws the database error message', async () => {
    db.result = { data: null, error: { message: 'cannot delete' } }

    await expect(deleteLiveNote('n1')).rejects.toThrow('cannot delete')
  })
})
