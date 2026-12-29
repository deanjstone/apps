import { describe, expect, it } from 'vitest'
import {
  DEFAULT_READING_VIEW_SETTINGS,
  parseReadingViewSettings,
  readReadingViewSettings,
  serializeReadingViewSettings,
  writeReadingViewSettings,
  type ReadingViewSettings,
} from './reading-view'

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    values,
  }
}

describe('reading view settings', () => {
  it('defaults to light, the app font, medium text and normal spacing', () => {
    expect(DEFAULT_READING_VIEW_SETTINGS).toEqual({
      theme: 'light',
      font: 'default',
      textSize: 'medium',
      lineSpacing: 'normal',
    })
    expect(parseReadingViewSettings(null)).toEqual(DEFAULT_READING_VIEW_SETTINGS)
    expect(parseReadingViewSettings(undefined)).toEqual(DEFAULT_READING_VIEW_SETTINGS)
    expect(parseReadingViewSettings('not json')).toEqual(DEFAULT_READING_VIEW_SETTINGS)
  })

  it('round-trips a saved choice through storage', () => {
    const storage = memoryStorage()
    const settings: ReadingViewSettings = {
      theme: 'night',
      font: 'aspekta',
      textSize: 'x-large',
      lineSpacing: 'relaxed',
    }

    writeReadingViewSettings(settings, storage)
    expect(readReadingViewSettings(storage)).toEqual(settings)
    // A fresh read (a reload) sees the same choice.
    expect(parseReadingViewSettings(storage.getItem('reader-reading-view'))).toEqual(settings)
  })

  it('falls back per field when a stored value is stale or invalid', () => {
    expect(
      parseReadingViewSettings(
        JSON.stringify({ theme: 'neon', font: 'aspekta', textSize: 'huge', lineSpacing: 'compact' }),
      ),
    ).toEqual({ theme: 'light', font: 'aspekta', textSize: 'medium', lineSpacing: 'compact' })
  })

  it('serializes to the stored JSON shape', () => {
    expect(serializeReadingViewSettings(DEFAULT_READING_VIEW_SETTINGS)).toBe(
      JSON.stringify(DEFAULT_READING_VIEW_SETTINGS),
    )
  })

  it('returns the defaults when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => undefined,
    }
    expect(readReadingViewSettings(blocked)).toEqual(DEFAULT_READING_VIEW_SETTINGS)
    expect(() => writeReadingViewSettings(DEFAULT_READING_VIEW_SETTINGS, blocked)).not.toThrow()
  })
})
