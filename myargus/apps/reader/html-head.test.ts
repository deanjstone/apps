// @vitest-environment node
// issue: the installed PWA keeps its launch-time status-bar colour after a system
// appearance change unless index.html carries the privaterepo/167 runtime theme-color
// script (the `app-html-head` registry item, v3.14.1 and later). Pin it, so the head
// cannot drift back to the two media-scoped metas alone.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(path.join(__dirname, file), 'utf8')
const html = read('index.html')
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1] ?? '')
const runtime = scripts.find((script) => script.includes('meta[name="theme-color"]'))

describe('index.html head (privaterepo/167)', () => {
  it('pins the registry to a release or commit, not a floating branch', () => {
    const config = JSON.parse(read('components.json'))
    const pin = /\/frontend\/([^/]+)\/r\/\{name\}\.json$/.exec(config.registries['@frontend'].url)?.[1] ?? ''
    expect(pin).toMatch(/^(?:v\d+\.\d+\.\d+|[0-9a-f]{40})$/)
  })

  it('keeps one light and one dark media-scoped theme-color meta for the first paint', () => {
    expect(html).toMatch(/<meta name="theme-color"[^>]*media="\(prefers-color-scheme: light\)"[^>]*content="#[0-9a-f]{6}"|<meta name="theme-color"[^>]*content="#[0-9a-f]{6}"[^>]*media="\(prefers-color-scheme: light\)"/i)
    expect(html).toMatch(/<meta name="theme-color"[^>]*media="\(prefers-color-scheme: dark\)"[^>]*content="#[0-9a-f]{6}"|<meta name="theme-color"[^>]*content="#[0-9a-f]{6}"[^>]*media="\(prefers-color-scheme: dark\)"/i)
  })

  it('carries the runtime theme-color script, ahead of the module entry', () => {
    expect(runtime).toBeDefined()
    expect(html.indexOf(runtime!)).toBeLessThan(html.indexOf('type="module"'))
  })

  it('swaps the scoped metas for one unscoped meta and sets color-scheme', () => {
    expect(runtime).toContain('removeChild')
    expect(runtime).toContain('setAttribute("name", "theme-color")')
    expect(runtime).toContain('colorScheme')
  })

  it('re-applies on resume, system mode change and theme or class change', () => {
    for (const trigger of ['"pageshow"', '"visibilitychange"', 'system.addEventListener("change"', 'MutationObserver', '"class", "data-theme"']) {
      expect(runtime).toContain(trigger)
    }
  })
})
