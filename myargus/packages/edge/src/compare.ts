import type { Plan } from './types'

// Sorted keys, so two plans built in different orders compare by content.
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).sort(([left], [right]) => (left < right ? -1 : 1))
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export interface PlanVerdict {
  match: boolean
  differences: string[]
}

// The part of a plan an apply acts on. Drift and the alias report describe the world as of the
// snapshot and change day to day, so they are reported and never compared.
const COMPARED = ['creates', 'updates', 'deletes', 'errors'] as const

// The stored-plan-must-match check: the PR stores its plan, and the apply job recomputes the plan
// for the deploy SHA and aborts unless this says match.
export const planMatches = (stored: Plan, recomputed: Plan): PlanVerdict => {
  const differences = COMPARED.filter((part) => canonical(stored[part]) !== canonical(recomputed[part]))
  return { match: differences.length === 0, differences }
}
