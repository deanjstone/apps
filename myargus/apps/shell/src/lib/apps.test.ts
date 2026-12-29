import { describe, expect, it } from 'vitest'
import { OTHER_APPS, SHELL_APP, SWITCHER_APPS } from './apps'

describe('app links', () => {
  it('builds every app link from the links registry', () => {
    expect(Object.fromEntries(SWITCHER_APPS.map(({ id, href }) => [id, href]))).toEqual({
      shell: '/',
      reader: 'https://example.invalid/reader/',
      knowledge: 'https://example.invalid/knowledge/',
      briefings: 'https://example.invalid/briefings/',
      jobs: 'https://example.invalid/jobs/',
      budget: 'https://budget.example.invalid/',
      stockade: 'https://stockade.example.invalid/',
      ops: 'https://ops.example.invalid/',
      mail: 'https://mail.example.invalid/',
      watchtower: 'https://watchtower.example.invalid/',
    })
  })

  it('keeps the shell entry on a router path, so it navigates in app', () => {
    expect(SHELL_APP).toMatchObject({ id: 'shell', name: 'myargus', href: '/' })
    expect(SWITCHER_APPS[0]).toEqual(SHELL_APP)
  })

  it('lists every other app and no shell page in the launcher', () => {
    expect(OTHER_APPS.map(({ id }) => id)).not.toContain('shell')
    expect(OTHER_APPS.map(({ href }) => href)).not.toContain('/plans')
  })

  it('links no app to knowledge.example.invalid', () => {
    expect(OTHER_APPS.filter(({ href }) => href.includes('knowledge.example.invalid'))).toEqual([])
  })
})
