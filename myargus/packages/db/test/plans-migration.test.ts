import { beforeAll, describe, expect, it } from 'vitest'
import type { PGlite, Transaction } from '@electric-sql/pglite'
import { asRole, createSupabaseDb, createUser, readMigration } from './supabase-pglite'

const MIGRATION = readMigration('20261008000000_plans_schema.sql')

let db: PGlite
let ownerId: string
let otherUserId: string
let planId: string
let stepId: string

async function insertPlan(tx: PGlite | Transaction, userId: string, slug: string): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO plans.plans (user_id, slug, title) VALUES ($1, $2, 'A plan') RETURNING id`,
    [userId, slug],
  )
  return rows[0].id
}

beforeAll(async () => {
  db = await createSupabaseDb()
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)

  ownerId = await createUser(db)
  otherUserId = await createUser(db)
  planId = await insertPlan(db, ownerId, 'dell-server')
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO plans.plan_steps (plan_id, position, title) VALUES ($1, 0, 'First step') RETURNING id`,
    [planId],
  )
  stepId = rows[0].id
})

describe('plans migration', () => {
  it('applies a second time without error', async () => {
    await expect(db.exec(MIGRATION)).resolves.toBeDefined()
    const { rows } = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM pg_policies WHERE schemaname = 'plans'`,
    )
    expect(rows[0].count).toBe(3)
  })

  describe('constraints', () => {
    it('rejects a duplicate slug, even for another user', async () => {
      await expect(insertPlan(db, otherUserId, 'dell-server')).rejects.toThrow(/plans_slug_key/)
    })

    it('rejects a slug that is not lowercase kebab-case', async () => {
      await expect(insertPlan(db, ownerId, 'Dell Server')).rejects.toThrow(/plans_slug_check/)
    })

    it('rejects a plan for a user that does not exist', async () => {
      await expect(insertPlan(db, '00000000-0000-0000-0000-000000000000', 'orphan')).rejects.toThrow(
        /plans_user_id_fkey/,
      )
    })

    it('rejects two steps at the same position in one plan', async () => {
      await expect(
        db.query(`INSERT INTO plans.plan_steps (plan_id, position, title) VALUES ($1, 0, 'Clash')`, [planId]),
      ).rejects.toThrow(/plan_steps_plan_id_position_key/)
    })

    it('rejects an unknown step kind and badge', async () => {
      await expect(
        db.query(`INSERT INTO plans.plan_steps (plan_id, position, title, kind) VALUES ($1, 9, 'x', 'other')`, [
          planId,
        ]),
      ).rejects.toThrow(/plan_steps_kind_check/)
      await expect(
        db.query(`INSERT INTO plans.plan_steps (plan_id, position, title, badge) VALUES ($1, 9, 'x', 'mac')`, [
          planId,
        ]),
      ).rejects.toThrow(/plan_steps_badge_check/)
    })

    it('deletes a plan’s steps with the plan', async () => {
      await asRole(db, 'service_role', null, async (tx) => {
        await tx.query('DELETE FROM plans.plans WHERE id = $1', [planId])
        const { rows } = await tx.query('SELECT 1 FROM plans.plan_steps WHERE plan_id = $1', [planId])
        expect(rows).toHaveLength(0)
      })
    })

    it('bumps updated_at on update', async () => {
      await db.query(`UPDATE plans.plans SET updated_at = '2000-01-01' WHERE id = $1`, [planId])
      await db.query(`UPDATE plans.plans SET title = 'Renamed' WHERE id = $1`, [planId])
      const { rows } = await db.query<{ updated_at: Date }>('SELECT updated_at FROM plans.plans WHERE id = $1', [
        planId,
      ])
      expect(rows[0].updated_at.getFullYear()).toBeGreaterThan(2000)
    })
  })

  describe('row level security', () => {
    it('denies anon any access to the schema', async () => {
      await expect(asRole(db, 'anon', null, (tx) => tx.query('SELECT * FROM plans.plans'))).rejects.toThrow(
        /permission denied for schema plans/,
      )
    })

    it('lets the owner read their plan and its steps', async () => {
      const { plans, steps } = await asRole(db, 'authenticated', ownerId, async (tx) => ({
        plans: (await tx.query('SELECT slug FROM plans.plans')).rows,
        steps: (await tx.query('SELECT id FROM plans.plan_steps')).rows,
      }))
      expect(plans).toEqual([{ slug: 'dell-server' }])
      expect(steps).toEqual([{ id: stepId }])
    })

    it('hides plans and steps from another user', async () => {
      const { plans, steps } = await asRole(db, 'authenticated', otherUserId, async (tx) => ({
        plans: (await tx.query('SELECT 1 FROM plans.plans')).rows,
        steps: (await tx.query('SELECT 1 FROM plans.plan_steps')).rows,
      }))
      expect(plans).toHaveLength(0)
      expect(steps).toHaveLength(0)
    })

    it('blocks the owner from creating, editing or deleting plans', async () => {
      await expect(asRole(db, 'authenticated', ownerId, (tx) => insertPlan(tx, ownerId, 'mine'))).rejects.toThrow(
        /permission denied for table plans/,
      )
      await expect(
        asRole(db, 'authenticated', ownerId, (tx) => tx.query(`UPDATE plans.plans SET title = 'x'`)),
      ).rejects.toThrow(/permission denied for table plans/)
      await expect(
        asRole(db, 'authenticated', ownerId, (tx) => tx.query('DELETE FROM plans.plan_steps')),
      ).rejects.toThrow(/permission denied for table plan_steps/)
    })

    it('lets the owner check off a step, and nothing else on it', async () => {
      const completed = await asRole(db, 'authenticated', ownerId, async (tx) => {
        await tx.query('UPDATE plans.plan_steps SET completed_at = now() WHERE id = $1', [stepId])
        return (await tx.query('SELECT completed_at FROM plans.plan_steps WHERE id = $1', [stepId])).rows
      })
      expect(completed).toEqual([{ completed_at: expect.any(Date) }])

      await expect(
        asRole(db, 'authenticated', ownerId, (tx) =>
          tx.query(`UPDATE plans.plan_steps SET title = 'x' WHERE id = $1`, [stepId]),
        ),
      ).rejects.toThrow(/permission denied for table plan_steps/)
    })

    it('stops another user checking off the owner’s step', async () => {
      const updated = await asRole(db, 'authenticated', otherUserId, async (tx) => {
        const result = await tx.query('UPDATE plans.plan_steps SET completed_at = now() WHERE id = $1', [stepId])
        return result.affectedRows
      })
      expect(updated).toBe(0)
    })

    it('lets the service role publish a plan with steps', async () => {
      const steps = await asRole(db, 'service_role', null, async (tx) => {
        const id = await insertPlan(tx, ownerId, 'published')
        await tx.query(
          `INSERT INTO plans.plan_steps (plan_id, position, kind, title, done_note, completed_at)
           VALUES ($1, 0, 'predone', 'Done already', 'Completed 8 Oct 2026', now()),
                  ($1, 1, 'user', 'To do', NULL, NULL)`,
          [id],
        )
        await tx.query(`UPDATE plans.plans SET subtitle = 'Edited' WHERE id = $1`, [id])
        return (await tx.query('SELECT kind FROM plans.plan_steps WHERE plan_id = $1 ORDER BY position', [id]))
          .rows
      })
      expect(steps).toEqual([{ kind: 'predone' }, { kind: 'user' }])
    })
  })
})
