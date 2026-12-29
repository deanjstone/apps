import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { OPERATIONS, PERSONAS, RLS_MATRIX, isAllowed, operationSql, seedApiTokens, seedFixture, seedLiveNotes, seedQuickLinks } from './rls-matrix'
import { createMigratedDb } from './supabase-pglite'

// Systematic isolation coverage: every app table x every operation x
// owner / other user / anon / service role, against the real migrations.
// Expectations live in rls-matrix.ts.

let db: PGlite

beforeAll(async () => {
  db = await createMigratedDb()
  await seedFixture(db)
  await seedLiveNotes(db)
  await seedApiTokens(db)
  await seedQuickLinks(db)
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe.each(Object.entries(RLS_MATRIX))('RLS on %s', (table, expectation) => {
  for (const operation of OPERATIONS) {
    for (const persona of PERSONAS) {
      const allowed = expectation.allowed[operation].includes(persona)
      it(`${operation}: ${persona} is ${allowed ? 'allowed' : 'denied'}`, async () => {
        expect(await isAllowed(db, persona, operationSql(table, expectation, operation))).toBe(allowed)
      })
    }
  }
})
