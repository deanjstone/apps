// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

// Cloudflare Web Analytics (automatic setup) injects its beacon into proxied HTML at the edge.
// Two things in the served headers or markup stop that: a `no-transform` Cache-Control (the edge
// may not modify the payload) and a Content-Security-Policy that does not allow the beacon.
// Issue: every page on example.invalid must keep both clear. Source:
// https://developers.cloudflare.com/web-analytics/faq/ (Cache-Control and CSP entries).

const appsDir = path.join(__dirname, '..')

const servedFiles = [
  'shell/index.html',
  'shell/public/_headers',
  'reader/index.html',
  'stockade/index.html',
  'stockade/public/_headers',
]

describe('Web Analytics automatic beacon is not blocked by served headers or markup', () => {
  for (const relativePath of servedFiles) {
    const source = readFileSync(path.join(appsDir, relativePath), 'utf8')

    it(`${relativePath} has no no-transform directive`, () => {
      expect(source.toLowerCase()).not.toContain('no-transform')
    })

    it(`${relativePath} sets no Content-Security-Policy that would block the beacon`, () => {
      expect(source.toLowerCase()).not.toContain('content-security-policy')
    })
  }
})
