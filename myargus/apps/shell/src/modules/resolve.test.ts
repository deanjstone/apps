import { describe, expect, it } from 'vitest'
import type { ListedModule, ModuleMount } from './types'
import { MOUNTS, PENDING_MODULES, SHELL_SERVED_MODULES } from './registry'
import { LISTED_MODULES } from './listed'
import { mountProblems, mountedModules, navModules } from './resolve'

const listed = (id: string): ListedModule => ({ host: 'example.invalid', id, path: `/${id}`, label: id.toUpperCase() })
const mount: ModuleMount = { load: async () => ({ default: () => null }) }

describe('mountedModules', () => {
  it('keeps the listed modules that have a mount, in file order, with the default backend base', () => {
    const result = mountedModules([listed('notes'), listed('one'), listed('two')], { two: mount, one: mount })
    expect(result.map(({ id, apiBase }) => [id, apiBase])).toEqual([
      ['one', '/api/one'],
      ['two', '/api/two'],
    ])
  })

  it('gives a mount its own same-origin base when it names one', () => {
    const [result] = mountedModules([listed('one')], { one: { ...mount, apiBase: '/api/jobs' } })
    expect(result?.apiBase).toBe('/api/jobs')
  })

  it.each(['https://api.example.com/one', '//api.example.com/one', 'api/one', ''])('refuses the base %j, which is not a same-origin path', (apiBase) => {
    expect(() => mountedModules([listed('one')], { one: { ...mount, apiBase } })).toThrow(/same-origin/)
  })
})

describe('navModules', () => {
  it('lists the shell-served modules ahead of the mounted ones, each in file order', () => {
    const result = navModules([listed('one'), listed('notes'), listed('two'), listed('pending')], { two: mount, one: mount }, ['notes'])
    expect(result.map(({ id, served }) => [id, served])).toEqual([
      ['notes', 'shell'],
      ['one', 'mount'],
      ['two', 'mount'],
    ])
  })
})

describe('mountProblems', () => {
  const run = (modules: ListedModule[], mounts: Record<string, ModuleMount>, shellServed: string[] = [], pending: string[] = []) =>
    mountProblems({ listed: modules, mounts, shellServed, pending })

  it('is empty when every listed module is mounted, served by the shell or pending', () => {
    expect(run([listed('a'), listed('b'), listed('c')], { a: mount }, ['b'], ['c'])).toEqual([])
  })

  it('names a listed module that has no mount', () => {
    expect(run([listed('a'), listed('orphan')], { a: mount })).toEqual([expect.stringContaining('orphan')])
  })

  it('names a pending module that is also mounted, so a merge ticket cannot leave it behind', () => {
    expect(run([listed('a')], { a: mount }, [], ['a'])).toEqual([expect.stringMatching(/a.*pending/)])
  })

  it('names a mount, a shell-served id or a pending id that no line of modules.yaml lists', () => {
    const problems = run([listed('a')], { a: mount, ghost: mount }, ['phantom'], ['spectre'])
    expect(problems).toHaveLength(3)
    expect(problems.join('\n')).toMatch(/ghost/)
    expect(problems.join('\n')).toMatch(/phantom/)
    expect(problems.join('\n')).toMatch(/spectre/)
  })
})

describe('the real registry', () => {
  it('has a mount, a shell route or a pending marker for every module edge/modules.yaml lists', () => {
    expect(mountProblems({ listed: LISTED_MODULES, mounts: MOUNTS, shellServed: SHELL_SERVED_MODULES, pending: PENDING_MODULES })).toEqual([])
  })
})
