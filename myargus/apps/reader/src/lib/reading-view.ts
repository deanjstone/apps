// The reading-view choices made from the article view: theme, font, text size
// and line spacing. They apply only to the article body and persist on this
// device (localStorage), independent of the app theme and font choices, which
// stay shared across apps. A stale or invalid stored field falls back to its
// default on its own, so one bad value never discards the rest.

import type { StorageLike } from '@/lib/theme-preference'
import { DEFAULT_FONT, type Font } from '@/lib/font-preference'

export const READING_THEMES = ['light', 'sepia', 'dark', 'night'] as const
export type ReadingTheme = (typeof READING_THEMES)[number]

export const READING_FONTS = ['default', 'aspekta'] as const
export type ReadingFont = Extract<Font, (typeof READING_FONTS)[number]>

export const TEXT_SIZES = ['small', 'medium', 'large', 'x-large'] as const
export type TextSize = (typeof TEXT_SIZES)[number]

export const TEXT_SIZE_FONT_SIZES: Record<TextSize, string> = {
  small: '0.875rem',
  medium: '1rem',
  large: '1.125rem',
  'x-large': '1.25rem',
}

export const LINE_SPACINGS = ['compact', 'normal', 'relaxed'] as const
export type LineSpacing = (typeof LINE_SPACINGS)[number]

export const LINE_SPACING_VALUES: Record<LineSpacing, string> = {
  compact: '1.55',
  normal: '1.75',
  relaxed: '2',
}

export type ReadingViewSettings = {
  theme: ReadingTheme
  font: ReadingFont
  textSize: TextSize
  lineSpacing: LineSpacing
}

export const DEFAULT_READING_VIEW_SETTINGS: ReadingViewSettings = {
  theme: 'light',
  font: DEFAULT_FONT,
  textSize: 'medium',
  lineSpacing: 'normal',
}

export const READING_VIEW_STORAGE_KEY = 'reader-reading-view'

const isOneOf = <T extends string>(value: unknown, options: readonly T[]): value is T =>
  typeof value === 'string' && (options as readonly string[]).includes(value)

export function parseReadingViewSettings(raw: string | null | undefined): ReadingViewSettings {
  if (!raw) return { ...DEFAULT_READING_VIEW_SETTINGS }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ...DEFAULT_READING_VIEW_SETTINGS }
  }
  if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_READING_VIEW_SETTINGS }
  const fields = parsed as Record<string, unknown>
  return {
    theme: isOneOf(fields.theme, READING_THEMES) ? fields.theme : DEFAULT_READING_VIEW_SETTINGS.theme,
    font: isOneOf(fields.font, READING_FONTS) ? fields.font : DEFAULT_READING_VIEW_SETTINGS.font,
    textSize: isOneOf(fields.textSize, TEXT_SIZES) ? fields.textSize : DEFAULT_READING_VIEW_SETTINGS.textSize,
    lineSpacing: isOneOf(fields.lineSpacing, LINE_SPACINGS)
      ? fields.lineSpacing
      : DEFAULT_READING_VIEW_SETTINGS.lineSpacing,
  }
}

export const serializeReadingViewSettings = (settings: ReadingViewSettings) => JSON.stringify(settings)

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readReadingViewSettings(storage: StorageLike | null = defaultStorage()): ReadingViewSettings {
  if (!storage) return { ...DEFAULT_READING_VIEW_SETTINGS }
  try {
    return parseReadingViewSettings(storage.getItem(READING_VIEW_STORAGE_KEY))
  } catch {
    return { ...DEFAULT_READING_VIEW_SETTINGS }
  }
}

export function writeReadingViewSettings(
  settings: ReadingViewSettings,
  storage: StorageLike | null = defaultStorage(),
) {
  if (!storage) return
  try {
    storage.setItem(READING_VIEW_STORAGE_KEY, serializeReadingViewSettings(settings))
  } catch {
    // Storage blocked or full: the choice still applies for this visit.
  }
}
