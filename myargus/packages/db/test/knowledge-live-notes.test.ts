import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asRole, createMigratedDb, createUser } from './supabase-pglite'

// The live-notes table holds the schedule and error state of /
// on the note row itself. Per-user isolation is covered by rls-matrix.ts; these
// tests pin the defaults and the constraints the UI and the tick rely on.

let db: PGlite
let ownerId: string

async function insertAsOwner(columns: string, values: unknown[]): Promise<Record<string, unknown>> {
  const placeholders = values.map((_, index) => `$${index + 1}`).join(', ')
  return asRole(db, 'authenticated', ownerId, async (tx) => {
    const { rows } = await tx.query<Record<string, unknown>>(
      `INSERT INTO knowledge_live_notes (${columns}) VALUES (${placeholders}) RETURNING *`,
      values,
    )
    return rows[0]
  })
}

beforeAll(async () => {
  db = await createMigratedDb()
  ownerId = await createUser(db)
}, 120_000)

afterAll(async () => {
  await db?.close()
})

describe('knowledge_live_notes', () => {
  it('owns an insert that omits user_id by the caller, with the starting state of a new note', async () => {
    const row = await insertAsOwner('title, objective, interval_minutes', ['Weekly digest', 'Summarise my week', 1440])

    expect(row).toMatchObject({
      user_id: ownerId,
      title: 'Weekly digest',
      objective: 'Summarise my week',
      body: '',
      interval_minutes: 1440,
      is_active: true,
      consecutive_failures: 0,
      last_run_at: null,
      last_error: null,
      last_error_at: null,
      pause_reason: null,
    })
  })

  it('rejects a cadence that is not a positive number of minutes', async () => {
    await expect(insertAsOwner('title, objective, interval_minutes', ['t', 'o', 0])).rejects.toThrow(/check/i)
  })

  it('rejects a pause reason other than user or auto-failure', async () => {
    await expect(
      insertAsOwner('title, objective, interval_minutes, is_active, pause_reason', ['t', 'o', 60, false, 'bored']),
    ).rejects.toThrow(/check/i)
  })

  it('rejects a pause reason on an active note, since it only means something while paused', async () => {
    await expect(
      insertAsOwner('title, objective, interval_minutes, is_active, pause_reason', ['t', 'o', 60, true, 'user']),
    ).rejects.toThrow(/check/i)
  })

  it('accepts both pause reasons on a paused note', async () => {
    const byUser = await insertAsOwner('title, objective, interval_minutes, is_active, pause_reason', ['a', 'o', 60, false, 'user'])
    const byFailure = await insertAsOwner(
      'title, objective, interval_minutes, is_active, pause_reason, consecutive_failures',
      ['b', 'o', 60, false, 'auto-failure', 3],
    )

    expect(byUser.pause_reason).toBe('user')
    expect(byFailure.pause_reason).toBe('auto-failure')
  })

  it('rejects a negative failure count', async () => {
    await expect(
      insertAsOwner('title, objective, interval_minutes, consecutive_failures', ['t', 'o', 60, -1]),
    ).rejects.toThrow(/check/i)
  })

  it('stamps updated_at on every update, ignoring a client-supplied value', async () => {
    const { rows } = await db.query<{ id: string; updated_at: Date }>(
      `INSERT INTO knowledge_live_notes (user_id, title, objective, interval_minutes)
       VALUES ($1, 't', 'o', 60) RETURNING id, updated_at`,
      [ownerId],
    )
    const { id, updated_at: before } = rows[0]

    await db.query(`UPDATE knowledge_live_notes SET body = 'new', updated_at = '2000-01-01' WHERE id = $1`, [id])
    const { rows: after } = await db.query<{ updated_at: Date }>(
      'SELECT updated_at FROM knowledge_live_notes WHERE id = $1',
      [id],
    )

    expect(after[0].updated_at.getTime()).toBeGreaterThan(before.getTime() - 1)
    expect(after[0].updated_at.getFullYear()).toBeGreaterThan(2000)
  })

  it('is removed with its user', async () => {
    const userId = await createUser(db)
    await db.query(
      `INSERT INTO knowledge_live_notes (user_id, title, objective, interval_minutes) VALUES ($1, 't', 'o', 60)`,
      [userId],
    )

    await db.query('DELETE FROM auth.users WHERE id = $1', [userId])

    const { rows } = await db.query('SELECT 1 FROM knowledge_live_notes WHERE user_id = $1', [userId])
    expect(rows).toEqual([])
  })
})
