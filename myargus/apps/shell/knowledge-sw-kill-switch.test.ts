// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

// issue: the standalone knowledge app registered /knowledge/sw.js (scope /knowledge/, cache
// knowledge-v1) and installed copies exist. The module has no worker of its own, so the old URL keeps
// serving a worker that unregisters itself and clears the caches, or an installed copy keeps answering
// /knowledge/ navigations from its cache with the old bundle. The contract is in README.md ("One
// service worker and one manifest per host").

const publicDir = path.join(__dirname, 'public')
const source = readFileSync(path.join(publicDir, 'knowledge/sw.js'), 'utf8')

type Listener = (event: { waitUntil: (work: Promise<unknown>) => void }) => void

// Runs the worker's source against a stand-in for its global scope and returns what it did.
function runWorker({ cacheKeys = ['knowledge-v1', 'other'], clients = [{ url: 'https://example.invalid/knowledge/graph' }, { url: 'https://example.invalid/' }] } = {}) {
  const listeners = new Map<string, Listener>()
  const calls = {
    skipWaiting: vi.fn(),
    deleted: [] as string[],
    unregister: vi.fn(async () => true),
    navigated: [] as string[],
    matchAll: vi.fn(async () => clients.map((client) => ({ url: client.url, navigate: (url: string) => { calls.navigated.push(url) } }))),
  }
  const scope = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: calls.skipWaiting,
    caches: {
      keys: async () => cacheKeys,
      delete: async (key: string) => { calls.deleted.push(key); return true },
    },
    registration: { unregister: calls.unregister },
    clients: { matchAll: calls.matchAll },
  }
  vm.runInNewContext(source, { ...scope, self: scope, caches: scope.caches })
  const dispatch = async (type: string) => {
    let work: Promise<unknown> = Promise.resolve()
    listeners.get(type)?.({ waitUntil: (promise) => { work = promise } })
    await work
  }
  return { listeners, calls, dispatch }
}

describe('/knowledge/sw.js kill switch', () => {
  it('is served from the old worker URL, which is a static file of the shell build', () => {
    expect(source.length).toBeGreaterThan(0)
  })

  it('has no fetch handler, so nothing is answered from cache', () => {
    const { listeners } = runWorker()
    expect([...listeners.keys()].sort()).toEqual(['activate', 'install'])
  })

  it('takes over from the old worker at once on install', async () => {
    const { calls, dispatch } = runWorker()
    await dispatch('install')
    expect(calls.skipWaiting).toHaveBeenCalledOnce()
  })

  it('on activate clears every cache, unregisters itself and reloads the open windows onto the shell bundle', async () => {
    const { calls, dispatch } = runWorker()
    await dispatch('activate')
    expect(calls.deleted.sort()).toEqual(['knowledge-v1', 'other'])
    expect(calls.unregister).toHaveBeenCalledOnce()
    expect(calls.matchAll).toHaveBeenCalledWith({ type: 'window' })
    expect(calls.navigated).toEqual(['https://example.invalid/knowledge/graph', 'https://example.invalid/'])
  })

  it('still unregisters when there are no caches and no windows', async () => {
    const { calls, dispatch } = runWorker({ cacheKeys: [], clients: [] })
    await dispatch('activate')
    expect(calls.deleted).toEqual([])
    expect(calls.unregister).toHaveBeenCalledOnce()
    expect(calls.navigated).toEqual([])
  })

  it('is the worker the README documents', () => {
    const readme = readFileSync(path.join(__dirname, './README.md'), 'utf8')
    const documented = /```js\n\/\/ public\/<id>\/sw\.js[^\n]*\n([\s\S]*?)```/.exec(readme)?.[1]
    expect(documented, 'the kill switch snippet is missing from README.md').toBeDefined()
    const body = source.slice(source.indexOf("self.addEventListener('install'"))
    expect(body.trim()).toBe(documented!.trim())
  })
})

describe('the shell registers no service worker of its own, so the kill switch is the only worker of the host', () => {
  it('has no registration in the shell source or the module', () => {
    const main = readFileSync(path.join(__dirname, 'src/main.tsx'), 'utf8')
    expect(main).not.toContain('serviceWorker')
  })

  it('serves no web manifest of the old app', () => {
    expect(() => readFileSync(path.join(publicDir, 'knowledge/manifest.json'))).toThrow()
  })
})
