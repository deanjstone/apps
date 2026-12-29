// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { themeInitScript } from './src/lib/theme-preference'

// Guards the move to frontend v3 (private-repo): the pin, the theme, and
// the local colour tokens that v3's theme replaces.

const root = __dirname
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')

// A theme block's `--background`; Ocean's, light, is the colour the manifest is derived from.
const themeBackground = (css: string, selector: string) => {
  const block = css.slice(css.indexOf(`${selector} {`))
  return /--background:\s*(#[0-9a-f]{6})/i.exec(block)?.[1].toLowerCase()
}

const SOURCES = import.meta.glob<string>(['./src/**/*.{ts,tsx}', '!./src/**/*.test.{ts,tsx}', '!./src/components/ui/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

// `success` and `warning` themselves are v3.8.0 status tokens now (src/index.css defines both, and the jobs module
// uses text-warning); only the local surface and border variants are gone.
const LOCAL_TOKEN = /\b(?:accent-shell|accent-knowledge|(?:text|border|bg)-(?:success|warning)-(?:surface|border))\b/g

describe('frontend v3 adoption', () => {
  it('pins the @frontend alias to the commit that carries the mobile layout and app tile grid', () => {
    const { registries } = JSON.parse(read('components.json')) as { registries: Record<string, { url: string }> }
    expect(registries['@frontend'].url).toBe(
      'https://raw.githubusercontent.com/deanjstone/frontend/v3.45.2/r/{name}.json',
    )
  })

  it('vendors the page-transition item and its colour core', () => {
    expect(read('src/components/ui/page-transition.tsx')).toContain('export function PageTransitionProvider')
    expect(read('src/lib/page-transition-core.ts')).toContain('export function resolveSweepLook')
    const { dependencies } = JSON.parse(read('package.json')) as { dependencies: Record<string, string> }
    expect(dependencies.glimm).toBe('0.4.1')
  })

  it('vendors the wrapping card-list, not the v3.22.0 copy that cut titles short', () => {
    const source = read('src/components/ui/card-list.tsx')
    expect(source).toContain('wrap-anywhere')
    expect(source).not.toContain('truncate')
  })

  it('no longer forces dark: the choice comes from the theme preference', () => {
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

  it('defines no colour tokens of its own', () => {
    const css = read('src/index.css')
    expect(css).not.toMatch(/--(?:color-)?(?:accent-shell|accent-knowledge)\b/)
  })

  it('styles with registry tokens, not the removed local ones', () => {
    expect(Object.keys(SOURCES)).toContain('./src/pages/Home.tsx')
    const offenders = Object.entries(SOURCES).flatMap(([file, source]) =>
      source.split('\n').flatMap((line, index) => [...line.matchAll(LOCAL_TOKEN)].map((match) => `${file}:${index + 1} ${match[0]}`)),
    )
    expect(offenders).toEqual([])
  })

  it('ships a root web manifest so Add to Home Screen opens a standalone app', () => {
    expect(read('index.html')).toContain('<link rel="manifest" href="/manifest.webmanifest" />')
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as Record<string, unknown> & { icons: { src: string; sizes: string }[] }
    expect(manifest).toMatchObject({ name: 'myargus', start_url: '/', scope: '/', display: 'standalone' })
    const css = read('src/index.css')
    expect(manifest.theme_color).toBe(themeBackground(css, '[data-theme="ocean"]'))
    expect(manifest.background_color).toBe(themeBackground(css, '[data-theme="ocean"]'))
    for (const icon of manifest.icons) expect(existsSync(path.join(root, 'public', icon.src))).toBe(true)
    expect(manifest.icons.map(({ sizes }) => sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
    expect(read('index.html')).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />')
  })

  it('detects a removed local token', () => {
    expect('text-accent-shell border-success-border'.match(LOCAL_TOKEN)).toEqual(['accent-shell', 'border-success-border'])
    expect('text-chart-2 border-chart-3/40 bg-primary'.match(LOCAL_TOKEN)).toBeNull()
  })

})
