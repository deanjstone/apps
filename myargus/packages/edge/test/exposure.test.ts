import { describe, expect, it } from 'vitest'
import { diffExposure, exposureList, exposureUnchanged } from '../src/exposure'
import { BASE_BYPASSES, baseRegistry, registryWith } from './helpers'

const STOCKADE = '{ host: stockade.example.invalid, platform: pages, target: stockade, audience: app, status: planned }'
const STOCKADE_EXPOSED = '{ host: stockade.example.invalid, audience: app, signup: invite, reason: invited member }'

describe('the exposure list', () => {
  it('is exposed.yaml: each exposed host and each bypass, with its reason, sorted by key', () => {
    const { items, errors } = exposureList(
      registryWith({
        hosts: [
          '{ host: example.invalid, platform: pages, target: myargus, audience: owner, status: live }',
          '{ host: api.example.invalid, platform: routes, audience: machine, status: live }',
          STOCKADE,
        ],
        exposed: [STOCKADE_EXPOSED],
      }),
    )

    expect(errors).toEqual([])
    expect(items).toEqual([
      { key: 'bypass api.example.invalid/reader/mcp', summary: 'verified by bearer: claude.ai connectors cannot do Access' },
      { key: 'host stockade.example.invalid', summary: 'app, signup: invite: invited member' },
    ])
  })

  it('is empty for a registry that exposes nothing', () => {
    expect(exposureList(registryWith({ bypasses: [] })).items).toEqual([])
  })

  it('reports the registry\'s errors and no items when apps.yaml cannot be read', () => {
    const { items, errors } = exposureList({ apps: 'not a mapping', exposed: {}, modules: {} })

    expect(items).toEqual([])
    expect(errors.map((error) => error.code)).toEqual(['invalid-shape'])
  })
})

describe('diffExposure', () => {
  const base = exposureList(baseRegistry()).items

  it('shows nothing for two equal lists', () => {
    expect(exposureUnchanged(diffExposure(base, base))).toBe(true)
  })

  it('shows a new exposure as added', () => {
    const head = exposureList(
      registryWith({
        hosts: [
          '{ host: example.invalid, platform: pages, target: myargus, audience: owner, status: live }',
          '{ host: api.example.invalid, platform: routes, audience: machine, status: live }',
          STOCKADE,
        ],
        exposed: [STOCKADE_EXPOSED],
      }),
    ).items

    expect(diffExposure(base, head)).toEqual({
      added: [{ key: 'host stockade.example.invalid', summary: 'app, signup: invite: invited member' }],
      removed: [],
      changed: [],
    })
  })

  it('shows a dropped bypass as removed and a reworded one as changed', () => {
    const none = exposureList(registryWith({ bypasses: [] })).items
    const reworded = exposureList(
      registryWith({ bypasses: [BASE_BYPASSES[0]?.replace('claude.ai connectors cannot do Access', 'MCP clients cannot do Access') ?? ''] }),
    ).items

    expect(diffExposure(base, none).removed.map((item) => item.key)).toEqual(['bypass api.example.invalid/reader/mcp'])
    expect(diffExposure(base, reworded).changed).toEqual([
      {
        key: 'bypass api.example.invalid/reader/mcp',
        from: 'verified by bearer: claude.ai connectors cannot do Access',
        to: 'verified by bearer: MCP clients cannot do Access',
      },
    ])
  })
})
