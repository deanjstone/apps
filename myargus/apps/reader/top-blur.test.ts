// @vitest-environment node
// issue (frontend#10): iOS drops its top blur only where a solid element over 10px tall
// sits at the top centre. The status fill keeps a 12px floor, and bare pages (sign-in) draw
// the status strip, so the installed PWA shows no blur on them.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(path.join(__dirname, file), 'utf8')

describe('top-of-page blur', () => {
  it('keeps the status fill at least 12px at every text size', () => {
    const shell = read('src/components/app-shell.tsx')
    expect(shell).toContain('h-[calc(env(safe-area-inset-top)+max(0.75rem,12px))]')
    expect(shell).not.toContain('h-[calc(env(safe-area-inset-top)+0.5rem)] bg-background')
  })

  it('aligns top padding, focus back, and landscape rail with the 12px status fill', () => {
    const shell = read('src/components/app-shell.tsx')
    expect(shell).toContain('pt-[calc(env(safe-area-inset-top)+max(0.75rem,12px))]')
    expect(shell).not.toContain('pt-[calc(env(safe-area-inset-top)+0.5rem)]')
    expect(shell).toContain('[--shell-top:calc(var(--safe-t)_+_min(4.25rem,102px))]')
    expect(shell).toContain('max-md:after:bg-[linear-gradient(to_bottom,var(--background),transparent)] [@media(orientation:landscape)_and_(max-height:500px)]:static')
    expect(shell).toContain('[@media(orientation:landscape)_and_(max-height:500px)]:top-[max(0.5rem,calc(var(--safe-t)+max(0.75rem,12px)))]')
    expect(read('src/components/focus-back.tsx')).toContain('top-[max(1rem,calc(var(--safe-t)+max(0.75rem,12px)))]')
  })

  it('pins the registry to a release that carries the aligned app-shell and status strip', () => {
    const config = JSON.parse(read('components.json'))
    expect(config.registries['@frontend'].url).toContain('/frontend/v3.45.2/')
  })

  it('ships the status strip for pages with no app shell', () => {
    expect(read('src/components/status-strip.tsx')).toContain('max(0.75rem,12px)')
    expect(read('src/components/login.tsx')).toContain('StatusStrip')
  })
})
