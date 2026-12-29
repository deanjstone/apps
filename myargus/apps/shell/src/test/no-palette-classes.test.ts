import { describe, expect, it } from 'vitest'

// Guard for frontend adoption: shell source styles with
// semantic tokens (bg-background, text-muted-foreground, border-destructive,
// text-accent-shell, bg-chart-1 …), never raw Tailwind palette classes. Tests are
// skipped because they may hold palette classes as fixture strings; components/ui
// is vendored byte-for-byte from the frontend registry. The same rule covers
// every workspace package's source.

const SOURCES = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../components/ui/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const PACKAGE_SOURCES = import.meta.glob<string>(
  ['../../../../packages/*/src/**/*.{ts,tsx}', '!../../../../packages/*/src/**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true }
)
const PALETTE_CLASS =
  /\b(?:bg|text|border|ring|from|to|via|fill|stroke|placeholder|outline|divide|shadow|caret|decoration|accent)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/g

function paletteOffenders(sources: Record<string, string>) {
  return Object.entries(sources).flatMap(([file, source]) =>
    source
      .split('\n')
      .flatMap((line, index) => [...line.matchAll(PALETTE_CLASS)].map((match) => `${file}:${index + 1} ${match[0]}`))
  )
}

describe('shell source', () => {
  it('uses semantic tokens instead of Tailwind palette classes', () => {
    expect(Object.keys(SOURCES)).toContain('../pages/Home.tsx')
    expect(paletteOffenders(SOURCES)).toEqual([])
  })

  it('detects a palette class', () => {
    expect('rounded bg-gray-900 text-white'.match(PALETTE_CLASS)).toEqual(['bg-gray-900', 'text-white'])
    expect('bg-background text-accent-shell border-chart-1/60'.match(PALETTE_CLASS)).toBeNull()
  })
})

describe('workspace package source', () => {
  it('uses semantic tokens instead of Tailwind palette classes', () => {
    expect(Object.keys(PACKAGE_SOURCES)).toContain('../../../../packages/db/src/index.ts')
    expect(paletteOffenders(PACKAGE_SOURCES)).toEqual([])
  })
})
