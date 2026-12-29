import { describe, expect, it } from 'vitest'
import { readAgentEngineUrl } from './agent-engine'

describe('readAgentEngineUrl', () => {
  it('returns null when unset or blank', () => {
    expect(readAgentEngineUrl(undefined)).toBeNull()
    expect(readAgentEngineUrl('   ')).toBeNull()
  })

  it('returns null for a value that is not an http(s) URL', () => {
    expect(readAgentEngineUrl('self-hosted:3105')).toBeNull()
    expect(readAgentEngineUrl('ftp://self-hosted')).toBeNull()
  })

  it('trims whitespace and trailing slashes', () => {
    expect(readAgentEngineUrl(' https://tailnet-host.example-tailnet.invalid/ ')).toBe('https://tailnet-host.example-tailnet.invalid')
  })
})
