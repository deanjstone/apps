import type { Plan } from './types'

// The stored plan: what the PR plan job keeps for the apply job to compare against (README, "The
// stored-plan check"). `edgeTree` is the git tree hash of edge/ the plan was made for, the key the
// apply job looks it up by, because a PR's head SHA is not the SHA that lands and is later promoted.
export interface StoredPlan {
  version: 1
  edgeTree: string | null
  commit: string | null
  capturedAt: string
  plan: Plan
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export const serialiseStoredPlan = (stored: StoredPlan): string => `${JSON.stringify(stored, null, 2)}\n`

const PLAN_PARTS = ['creates', 'updates', 'deletes', 'drift', 'aliases', 'errors']

// The engine wrote this file, so a check of the six lists is enough to trust the rest of its shape.
const isPlan = (value: unknown): value is Plan => isRecord(value) && PLAN_PARTS.every((part) => Array.isArray(value[part]))

export const parseStoredPlan = (text: string): StoredPlan => {
  const raw: unknown = JSON.parse(text)
  if (!isRecord(raw) || raw.version !== 1 || typeof raw.capturedAt !== 'string' || !isPlan(raw.plan)) {
    throw new Error(`not a stored edge plan (expected version 1 with capturedAt and a plan holding ${PLAN_PARTS.join(', ')})`)
  }
  return {
    version: 1,
    edgeTree: typeof raw.edgeTree === 'string' ? raw.edgeTree : null,
    commit: typeof raw.commit === 'string' ? raw.commit : null,
    capturedAt: raw.capturedAt,
    plan: raw.plan,
  }
}
