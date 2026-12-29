// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { themeInitScript } from './src/lib/theme-preference'

// Guards the move to frontend v3: the pin, the theme, the page frame,
// and the local overrides that v3's theme replaces. Ported from apps/shell.

const root = __dirname
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')

const themeBackground = (css: string, selector: string) => {
  const block = css.split(`${selector} {`)[1]?.split('}')[0] ?? ''
  return /--background:\s*(#[0-9a-f]{6})/i.exec(block)?.[1]
}

describe('frontend v3 adoption', () => {
  it('pins the @frontend alias to the commit that carries the floating cards and focus-back', () => {
    const { registries } = JSON.parse(read('components.json')) as { registries: Record<string, { url: string }> }
    expect(registries['@frontend'].url).toBe(
      'https://raw.githubusercontent.com/deanjstone/frontend/v3.45.2/r/{name}.json',
    )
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
    const css = read('src/style.css')
    for (const theme of ['default', 't3-chat', 'grove', 'ocean', 'ember', 'iris']) {
      expect(css).toContain(`[data-theme="${theme}"] {`)
      expect(css).toContain(`[data-theme="${theme}"].dark {`)
    }
  })

  it('defines no colour tokens of its own: no blue accent, no success or warning extension', () => {
    const css = read('src/style.css')
    expect(css).not.toContain('stockade accent')
    expect(css).not.toContain('myargus DESIGN.md extensions')
    expect(css).not.toContain('oklch(0.714 0.143 254.624)')
  })

  it('takes the PWA colours from the Ocean theme, not the old fixed dark', () => {
    const css = read('src/style.css')
    const light = themeBackground(css, '[data-theme="ocean"]')
    const dark = themeBackground(css, '[data-theme="ocean"].dark')
    expect(light).toBeDefined()
    expect(dark).toBeDefined()

    const html = read('index.html')
    expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: light)" content="${light}" />`)
    expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${dark}" />`)

    const config = read('vite.config.ts')
    expect(config).toContain(`theme_color: '${dark}'`)
    expect(config).toContain(`background_color: '${dark}'`)
    expect(`${html}${config}`).not.toContain('#030712')
  })
})
