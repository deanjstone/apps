import { describe, expect, it } from 'vitest'
import { LISTED_MODULES, parseModules } from './listed'

const SOURCE = `
modules:
  - { host: example.invalid, id: briefings, path: /briefings, label: Briefings }
  - { host: ops.example.invalid, id: hub, path: /hub, label: Hub }
  - { host: example.invalid, id: extra, path: /extra, label: Extra }
`

describe('parseModules', () => {
  it('keeps the entries of one host, in file order', () => {
    expect(parseModules(SOURCE, 'example.invalid')).toEqual([
      { host: 'example.invalid', id: 'briefings', path: '/briefings', label: 'Briefings' },
      { host: 'example.invalid', id: 'extra', path: '/extra', label: 'Extra' },
    ])
  })

  it.each([
    ['not a mapping', '- a'],
    ['no modules list', 'other: []'],
    ['an entry that is not a mapping', 'modules: [plans]'],
    ['an entry with a missing field', 'modules:\n  - { host: example.invalid, id: briefings, path: /briefings }'],
    ['an entry with a path that is not absolute', 'modules:\n  - { host: example.invalid, id: briefings, path: briefings, label: Briefings }'],
  ])('refuses %s', (_name, source) => {
    expect(() => parseModules(source, 'example.invalid')).toThrow(/modules\.yaml/)
  })
})

describe('LISTED_MODULES', () => {
  it('is the example.invalid half of edge/modules.yaml, and none of the ops host', () => {
    expect(LISTED_MODULES.map(({ id, path }) => [id, path])).toEqual([
      ['briefings', '/briefings'],
      ['knowledge', '/knowledge'],
      ['jobs', '/jobs'],
    ])
  })
})
