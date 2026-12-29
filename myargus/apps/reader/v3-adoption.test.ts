// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { readingThemeInitScript } from './src/lib/reading-theme-preference'
import { themeInitScript } from './src/lib/theme-preference'

// Guards the move to frontend v3: the pin, the theme, and the
// per-app overrides that v3's themes replace.

const read = (file: string) => readFileSync(path.join(__dirname, file), 'utf8')

const SOURCES = import.meta.glob<string>(['./src/**/*.{ts,tsx,css}', '!./src/**/*.test.{ts,tsx}', '!./src/components/ui/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

// A theme block's `--background`; Ocean's, light and dark, is the colour the PWA frame is derived from.
const themeBackground = (css: string, selector: string) => {
  const block = css.slice(css.indexOf(`${selector} {`))
  return /--background:\s*(#[0-9a-f]{6})/i.exec(block)?.[1].toLowerCase()
}

describe('frontend v3 adoption', () => {
  it('pins the @frontend alias to the commit that carries the reading theme', () => {
    const { registries } = JSON.parse(read('components.json')) as { registries: Record<string, { url: string }> }
    expect(registries['@frontend'].url).toBe(
      'https://raw.githubusercontent.com/deanjstone/frontend/v3.45.2/r/{name}.json',
    )
  })

  it('vendors the card-list whose ordinary card wraps its title', () => {
    const source = read('src/components/card-list.tsx')
    expect(source).toContain('wrap-anywhere')
  })

  it('keeps the reading theme colours out of article-prose.css and in the shared theme-reading item', () => {
    const prose = read('src/article-prose.css')
    expect(prose).not.toContain('[data-reading-theme')
    expect(prose).not.toMatch(/--reading-(?:bg|fg|border|highlight-bg|highlight-fg|highlight-border)\s*:/)
    expect(prose).not.toMatch(/--tw-prose-(?:body|headings|links)\s*:\s*#/)
    const css = read('src/index.css')
    for (const theme of ['light', 'sepia', 'dark', 'night']) {
      expect(css).toContain(`[data-reading-theme="${theme}"][data-reading-theme="${theme}"][data-reading-theme="${theme}"]`)
    }
    const card = read('src/components/ui/reading-card.tsx')
    expect(card).toContain('px-4 pt-4 pb-6')
    expect(card).toContain('sm:px-6 sm:pt-6')
  })

  it('applies the stored reading theme before first paint, falling back to an older saved reading view', () => {
    const html = read('index.html')
    expect(html).toContain(`<script>${readingThemeInitScript()}</script>`)
    expect(html).toContain('localStorage.getItem("reader-reading-view")')
    expect(html.indexOf(readingThemeInitScript())).toBeLessThan(html.indexOf('type="module"'))
  })

  it('no longer force dark: the choice comes from the theme preference', () => {
    expect(read('index.html')).not.toMatch(/<html[^>]*class="dark"/)
  })

  it('lets the page draw under the iPhone status bar and home indicator', () => {
    const viewport = read('index.html').match(/<meta name="viewport" content="([^"]*)"/)
    expect(viewport).not.toBeNull()
    const directives = viewport![1].split(',').map((directive) => directive.trim())
    expect(directives).toContain('viewport-fit=cover')
    expect(directives).toContain('width=device-width')
    expect(directives).toContain('initial-scale=1')
  })

  it('applies the stored theme before first paint with the registry script', () => {
    expect(read('index.html')).toContain(`<script>${themeInitScript()}</script>`)
  })

  it('ships the six themes, each light and dark', () => {
    const css = read('src/index.css')
    for (const theme of ['default', 't3-chat', 'grove', 'ocean', 'ember', 'iris']) {
      expect(css).toContain(`[data-theme="${theme}"] {`)
      expect(css).toContain(`[data-theme="${theme}"].dark {`)
    }
  })

  it('keeps no per-app accent: the indigo --primary and --ring overrides are gone', () => {
    const css = read('src/index.css')
    expect(css).not.toMatch(/reader brand accent/)
    expect(css).not.toContain('oklch(0.511 0.262 276.966)')
    expect(css.match(/^:root \{/gm)).toHaveLength(1)
    expect(css.match(/^\.dark \{/gm)).toHaveLength(1)
  })

  it('derives the PWA frame from the Ocean theme, not the old slate', () => {
    const css = read('src/index.css')
    const light = themeBackground(css, '[data-theme="ocean"]')
    const dark = themeBackground(css, '[data-theme="ocean"].dark')
    expect(light).toBeDefined()
    expect(dark).toBeDefined()

    const html = read('index.html')
    const metas = [...html.matchAll(/<meta name="theme-color" media="([^"]*)" content="([^"]*)"/g)]
    expect(metas.map(([, media, colour]) => [colour, media])).toEqual([
      [light, '(prefers-color-scheme: light)'],
      [dark, '(prefers-color-scheme: dark)'],
    ])

    const config = read('vite.config.ts')
    expect(config).toContain(`theme_color: '${light}'`)
    expect(config).toContain(`background_color: '${light}'`)
    expect(`${html}${config}`).not.toMatch(/#0f172a|#030712/i)
  })

  it('styles with registry tokens, not the removed palette or local ones', () => {
    expect(Object.keys(SOURCES)).toContain('./src/pages/LibraryView.tsx')
    const removed = /\b(?:accent-shell|accent-knowledge|prose-slate|prose-invert)\b/g
    const offenders = Object.entries(SOURCES).flatMap(([file, source]) =>
      source.split('\n').flatMap((line, index) => [...line.matchAll(removed)].map((match) => `${file}:${index + 1} ${match[0]}`)),
    )
    expect(offenders).toEqual([])
  })

  it('keeps the link-pill tints readable on every theme, light and dark', () => {
    const css = read('src/index.css')
    const pills = read('src/link-pill.css')
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
        .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const contrast = (a: string, b: string) => {
      const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (high + 0.05) / (low + 0.05)
    }
    const light = [...pills.matchAll(/^\.link-pill--(\w+) \{\s*--link-pill-tint: (#[0-9a-f]{6})/gm)].map(([, kind, hex]) => [kind, hex])
    const dark = [...pills.matchAll(/^\.dark \.link-pill--(\w+) \{\s*--link-pill-tint: (#[0-9a-f]{6})/gm)].map(([, kind, hex]) => [kind, hex])
    expect(light.length).toBeGreaterThanOrEqual(4)
    expect(dark.length).toBeGreaterThanOrEqual(4)

    const unreadable: string[] = []
    for (const theme of ['default', 't3-chat', 'grove', 'ocean', 'ember', 'iris']) {
      for (const [suffix, set] of [['', light], ['.dark', dark]] as const) {
        const background = themeBackground(css, `[data-theme="${theme}"]${suffix}`)!
        for (const [kind, hex] of set) {
          if (contrast(hex, background) < 4.5) unreadable.push(`${theme}${suffix} ${kind} ${hex} on ${background}`)
        }
      }
    }
    expect(unreadable).toEqual([])
  })
})
