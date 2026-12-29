// @vitest-environment jsdom
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { DEFAULT_FONT, FONTS, applyFont, fontInitScript, parseFont, readFont, writeFont } from './src/lib/font-preference'
import { ALL_THEMES, themeInitScript } from './src/lib/theme-preference'

// issue: the optional DS theme and the Aspekta + Azeret Mono
// font, chosen per device and applied before first paint. A device that never opts in must
// look exactly as it did, so these pin both the wiring and the "nothing changes by default" side.

const root = __dirname
const STYLESHEET = 'src/index.css'
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')
const sha256 = (file: string) => createHash('sha256').update(readFileSync(path.join(root, file))).digest('hex')

// The original OFL files, byte for byte, pinned (frontend registry/fonts/fonts.json).
const FONT_FILES: Record<string, string> = {
  'AspektaVF.woff2': '373dc70ab4a1712327ee294dfbfc1b4dfc1f0afc027df62d9b8b0eb4fec01781', // sha256
  'AzeretMono-Regular.woff2': 'f0d847a45bbc123cecbb816402d1a7d9bbadcfe5f4e0a522978b9724486c7cf0', // sha256
  'AzeretMono-Medium.woff2': '426e16aabc531defd3929eb947d3e9a788a95080261da86b8136e7fd3cb9516d', // sha256
  'AzeretMono-SemiBold.woff2': '3af3bf7cd7f32343efd21504cde1c987cf919b404e99368a1f622db54759ace8', // sha256
  'AzeretMono-Bold.woff2': '94cdef513e0181d9444b273dd9d235257ec55b4f07a25b1a593b9b77a909e634', // sha256
}
const LICENCES = ['LICENSE-Aspekta.txt', 'OFL-Azeret-Mono.txt']
const AUTHORS = 'AUTHORS-Azeret-Mono.txt'

const memoryStorage = () => {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

describe('theme and font options', () => {
  it('offers DS as a seventh theme and Aspekta as a second font', () => {
    expect(ALL_THEMES).toEqual(['default', 't3-chat', 'grove', 'ocean', 'ember', 'iris', 'ds'])
    expect(FONTS).toEqual(['default', 'aspekta'])
  })

  it('applies the stored theme and font before first paint with the registry scripts', () => {
    const html = read('index.html')
    expect(html).toContain(`<script>${themeInitScript()}</script>`)
    expect(html).toContain(`<script>${fontInitScript()}</script>`)
    expect(html.indexOf(fontInitScript())).toBeLessThan(html.indexOf('type="module"'))
    expect(themeInitScript()).toContain('"ds"')
  })

  it('ships the DS theme in light and dark, scoped to its own attribute', () => {
    const css = read(STYLESHEET)
    expect(css).toContain('[data-theme="ds"] {')
    expect(css).toContain('[data-theme="ds"].dark {')
    expect(css).toContain('@supports (corner-shape: squircle)')
  })

  it('loads the font faces from the stylesheet, and only a data-font attribute switches to them', () => {
    expect(read(STYLESHEET)).toContain('@import "./ds-fonts.css";')
    const faces = read('src/ds-fonts.css')
    expect(faces).toContain('[data-font="aspekta"][data-font="aspekta"] {')
    const urls = [...faces.matchAll(/url\("\/fonts\/ds\/([^"]+)"\)/g)].map((match) => match[1])
    expect(urls.sort()).toEqual(Object.keys(FONT_FILES).sort())
    for (const url of urls) expect(existsSync(path.join(root, 'public/fonts/ds', url!))).toBe(true)
  })

  it('serves the original font files and their licences, unrenamed and unmodified', () => {
    for (const [file, digest] of Object.entries(FONT_FILES)) expect(sha256(`public/fonts/ds/${file}`)).toBe(digest)
    for (const licence of LICENCES) expect(read(`public/fonts/ds/${licence}`)).toContain('SIL OPEN FONT LICENSE')
    expect(read(`public/fonts/ds/${AUTHORS}`)).toContain('Displaay')
    expect(read('src/ds-fonts.css')).toContain('font-family: "Aspekta Variable";')
  })

  it('does not precache the fonts for a device that never opts in', () => {
    const config = read('vite.config.ts')
    if (config.includes('woff2')) expect(config).toMatch(/globIgnores:\s*\[[^\]]*fonts\/ds/)
  })

  it('leaves the default font alone: no attribute, no change to the page', () => {
    expect(DEFAULT_FONT).toBe('default')
    expect(parseFont(null)).toBe('default')
    expect(parseFont('comic-sans')).toBe('default')
    expect(readFont({ cookies: { cookie: '' }, storage: memoryStorage() })).toBe('default')
    const root = document.createElement('div')
    root.setAttribute('data-font', 'aspekta')
    applyFont('default', { root })
    expect(root.hasAttribute('data-font')).toBe(false)
    applyFont('aspekta', { root })
    expect(root.getAttribute('data-font')).toBe('aspekta')
  })

  it('keeps the font per device in its own cookie and storage key, apart from the theme', () => {
    const storage = memoryStorage()
    const cookies = { cookie: '' }
    writeFont('aspekta', { cookies, storage, cookieDomain: '.example.invalid', secure: true })
    expect(storage.getItem('ds-font')).toBe('aspekta')
    expect(cookies.cookie).toContain('ds-font=aspekta')
    expect(cookies.cookie).toContain('Domain=.example.invalid')
    expect(storage.getItem('ds-theme')).toBeNull()
    expect(readFont({ cookies: { cookie: '' }, storage })).toBe('aspekta')
  })
})
