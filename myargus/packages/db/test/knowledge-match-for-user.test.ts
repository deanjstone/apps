import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asRole, createMigratedDb, createUser, readMigration } from './supabase-pglite'

// match_knowledge_chats_for_user is the live-notes refresh's semantic
// search. agent-engine calls it with the service role, which carries no
// auth.uid(), so the owner is an explicit argument. That makes it a way to read
// any user's chats, so only service_role may execute it.

let db: PGlite
let ownerId: string
let otherId: string

// A 768-d unit vector pointing mostly along `axis`.
function vectorAlong(axis: number, lean = 0): string {
  const values = Array.from({ length: 768 }, (_, index) => (index === axis ? 1 : index === axis + 1 ? lean : 0))
  return `[${values.join(',')}]`
}

const search = (userId: string, threshold = 0.5, count = 10) =>
  `SELECT id, title, summary, tags, similarity FROM match_knowledge_chats_for_user('${userId}', '${vectorAlong(0)}'::vector, ${threshold}, ${count})`

beforeAll(async () => {
  db = await createMigratedDb()
  ownerId = await createUser(db)
  otherId = await createUser(db)
  await db.query(
    `INSERT INTO knowledge_chats (id, title, summary, tags, user_id, embedding) VALUES
       ('owner-close', 'Passkeys', 'Chose WebAuthn.', ARRAY['auth'], $1, $3::vector),
       ('owner-near',  'Login',    'Session cookies.', ARRAY[]::text[], $1, $4::vector),
       ('owner-far',   'Garden',   'Tomatoes.',        ARRAY[]::text[], $1, $5::vector),
       ('owner-none',  'Unembedded', NULL,             NULL,            $1, NULL),
       ('other-close', 'Passkeys too', 'Not yours.',   ARRAY[]::text[], $2, $3::vector)`,
    [ownerId, otherId, vectorAlong(0), vectorAlong(0, 0.9), vectorAlong(5)],
  )
}, 120_000)

afterAll(async () => {
  await db?.close()
})

describe('match_knowledge_chats_for_user', () => {
  it('returns the named user’s chats above the threshold, closest first, with summary and tags', async () => {
    const rows = await asRole(db, 'service_role', null, async (tx) => (await tx.query<Record<string, unknown>>(search(ownerId))).rows)
    expect(rows.map((row) => row.id)).toEqual(['owner-close', 'owner-near'])
    expect(rows[0]).toMatchObject({ title: 'Passkeys', summary: 'Chose WebAuthn.', tags: ['auth'] })
    expect(rows[0].similarity as number).toBeCloseTo(1, 5)
  })

  it('never returns another user’s chats', async () => {
    const rows = await asRole(db, 'service_role', null, async (tx) => (await tx.query<{ id: string }>(search(otherId))).rows)
    expect(rows.map((row) => row.id)).toEqual(['other-close'])
  })

  it('honours the match count', async () => {
    const rows = await asRole(db, 'service_role', null, async (tx) => (await tx.query<{ id: string }>(search(ownerId, 0, 1))).rows)
    expect(rows.map((row) => row.id)).toEqual(['owner-close'])
  })

  it.each(['anon', 'authenticated'] as const)('cannot be executed by %s', async (role) => {
    await expect(asRole(db, role, ownerId, (tx) => tx.query(search(ownerId)))).rejects.toThrow(/permission denied/)
  })

  it('pins its search_path', async () => {
    const { rows } = await db.query<{ config: string[] | null }>(
      `SELECT proconfig AS config FROM pg_proc WHERE proname = 'match_knowledge_chats_for_user'`,
    )
    expect(rows[0].config?.some((setting) => setting.startsWith('search_path='))).toBe(true)
  })

  it('applies a second time without error', async () => {
    await expect(db.exec(readMigration('20261023000000_knowledge_match_for_user.sql'))).resolves.toBeDefined()
  })
})
