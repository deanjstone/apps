import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ID, OWNER, runAs, seedApiTokens, seedFixture } from './rls-matrix'
import { createMigratedDb } from './supabase-pglite'

// Share-sheet tokens: the Worker's lookup is a digest match filtered to
// unrevoked rows, a revoke keeps the row for the Settings list, and the digest is
// unique so one token can never belong to two users.

let db: PGlite

beforeAll(async () => {
  db = await createMigratedDb()
  await seedFixture(db)
  await seedApiTokens(db)
}, 120_000)

afterAll(async () => {
  await db?.close()
})

// What workers/reader-api sends: GET api_tokens?token_hash=eq.<hash>&revoked_at=is.null
const LOOKUP = `SELECT id, user_id FROM reader.api_tokens WHERE token_hash = $1 AND revoked_at IS NULL LIMIT 1`

describe('reader.api_tokens', () => {
  it('stores one row per digest', async () => {
    await expect(
      db.query(`INSERT INTO reader.api_tokens (user_id, name, token_hash) VALUES ($1, 'Copy', 'hash-owner')`, [OWNER]),
    ).rejects.toThrow(/api_tokens_hash|duplicate key/)
  })

  it('refuses a blank name', async () => {
    await expect(
      db.query(`INSERT INTO reader.api_tokens (user_id, name, token_hash) VALUES ($1, '  ', 'hash-blank')`, [OWNER]),
    ).rejects.toThrow(/api_tokens_name_not_blank/)
  })

  it('finds an unrevoked digest as the service role', async () => {
    const rows = await runAs(db, 'service', async (tx) => (await tx.query(LOOKUP, ['hash-owner'])).rows)
    expect(rows).toEqual([{ id: ID.apiTokenOwner, user_id: OWNER }])
  })

  it('records a successful use', async () => {
    await db.query(`UPDATE reader.api_tokens SET last_used_at = now() WHERE id = $1`, [ID.apiTokenOwner])
    const { rows } = await db.query<{ last_used_at: Date | null }>(
      `SELECT last_used_at FROM reader.api_tokens WHERE id = $1`,
      [ID.apiTokenOwner],
    )
    expect(rows[0].last_used_at).not.toBeNull()
  })

  it('keeps a revoked row, and the lookup skips it', async () => {
    await db.query(`UPDATE reader.api_tokens SET revoked_at = now() WHERE id = $1`, [ID.apiTokenOwner])

    const stillListed = await db.query<{ revoked_at: Date | null }>(
      `SELECT revoked_at FROM reader.api_tokens WHERE id = $1`,
      [ID.apiTokenOwner],
    )
    expect(stillListed.rows[0].revoked_at).not.toBeNull()

    const rows = await runAs(db, 'service', async (tx) => (await tx.query(LOOKUP, ['hash-owner'])).rows)
    expect(rows).toEqual([])
  })

  it('cascades when the user is deleted', async () => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO auth.users (id) VALUES (gen_random_uuid()) RETURNING id`,
    )
    const userId = rows[0].id
    await db.query(`INSERT INTO reader.api_tokens (user_id, name, token_hash) VALUES ($1, 'Temp', 'hash-temp')`, [userId])
    await db.query(`DELETE FROM auth.users WHERE id = $1`, [userId])
    const left = await db.query(`SELECT 1 FROM reader.api_tokens WHERE token_hash = 'hash-temp'`)
    expect(left.rows).toEqual([])
  })
})
