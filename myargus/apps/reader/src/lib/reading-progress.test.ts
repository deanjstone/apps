import { describe, expect, it } from 'vitest'
import {
  FINISHED_PROGRESS_PERCENT,
  isFinishedProgress,
  scrollPercentForPosition,
  targetScrollYForProgress,
} from './reading-progress'

const DIMS = { scrollHeight: 2000, innerHeight: 800, offsetTop: 100 }

describe('reading progress position', () => {
  it('marks 95% and above as finished, matching the save threshold', () => {
    expect(FINISHED_PROGRESS_PERCENT).toBe(95)
    expect(isFinishedProgress(95)).toBe(true)
    expect(isFinishedProgress(100)).toBe(true)
    expect(isFinishedProgress(94)).toBe(false)
    expect(isFinishedProgress(0)).toBe(false)
    expect(isFinishedProgress(null)).toBe(false)
    expect(isFinishedProgress(undefined)).toBe(false)
  })

  it('maps a scroll position to a percent, clamped to 0-100', () => {
    expect(scrollPercentForPosition({ scrollY: 140, ...DIMS })).toBe(42)
    expect(scrollPercentForPosition({ scrollY: 0, ...DIMS })).toBe(35)
    expect(scrollPercentForPosition({ scrollY: 0, scrollHeight: 2000, innerHeight: 800, offsetTop: 1000 })).toBe(0)
    expect(scrollPercentForPosition({ scrollY: 5000, ...DIMS })).toBe(100)
    expect(scrollPercentForPosition({ scrollY: 0, scrollHeight: 0, innerHeight: 800, offsetTop: 100 })).toBe(0)
  })

  it('inverts the mapping: a saved percent restores to its scroll position', () => {
    expect(targetScrollYForProgress(42, DIMS)).toBe(140)
    const restored = targetScrollYForProgress(42, DIMS)
    expect(scrollPercentForPosition({ scrollY: restored, ...DIMS })).toBe(42)
  })

  it('opens a finished article at the top', () => {
    expect(targetScrollYForProgress(95, DIMS)).toBe(0)
    expect(targetScrollYForProgress(100, DIMS)).toBe(0)
  })

  it('opens an unstarted article at the top and never restores a negative position', () => {
    expect(targetScrollYForProgress(0, DIMS)).toBe(0)
    expect(targetScrollYForProgress(null, DIMS)).toBe(0)
    expect(targetScrollYForProgress(undefined, DIMS)).toBe(0)
    expect(targetScrollYForProgress(Number.NaN, DIMS)).toBe(0)
    expect(targetScrollYForProgress(-10, DIMS)).toBe(0)
    // A small saved percent whose position is above the top clamps to 0.
    expect(targetScrollYForProgress(4, DIMS)).toBe(0)
  })
})
