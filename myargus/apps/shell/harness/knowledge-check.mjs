// Browser check for the knowledge view harness. Run with the harness
// server up (`pnpm --filter @myargus/shell harness`):
//   node apps/shell/harness/knowledge-check.mjs [screenshot-dir]
// agent-memory is never contacted: its origin is intercepted with fixture hits.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const BASE = process.env.HARNESS_URL ?? 'http://localhost:5175/knowledge'
const MEMORY_MCP = 'https://agent-memory.harness.test'
const outDir = process.argv[2] ?? 'harness-screenshots'
mkdirSync(outDir, { recursive: true })

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const memoryHits = [
  { id: 'u1', key: 'remote_only_rotation_policy', content: 'Rotate every Bitwarden secret quarterly; agent-memory only, never synced locally.', tags: [], type: 'decision', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-07T00:00:00Z', similarity: 0.97 },
  { id: 'u2', key: 'fact_bitwarden', content: 'Bitwarden is the source of truth for every credential.', tags: [], type: 'fact', created_at: '2026-09-30T00:00:00Z', updated_at: '2026-10-06T00:00:00Z', similarity: 0.95 },
]

const browser = await chromium.launch()
const shot = (page, name) => page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true })
const resultTitles = async page => (await page.locator('[data-slot="card-list-item"]').allInnerTexts()).map(text => text.split('\n')[0])

async function searchFor(page, query) {
  await page.getByPlaceholder('Search your conversations…').fill(query)
  await page.waitForTimeout(900) // 600ms debounce + render
}

// 1. agent-memory disabled: local memory nodes are searchable and filterable.
{
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 } })
  const page = await context.newPage()
  let memoryCalls = 0
  await page.route(`${MEMORY_MCP}/**`, route => { memoryCalls++; return route.abort() })
  await page.goto(`${BASE}`)
  await searchFor(page, 'bitwarden secrets')
  let titles = await resultTitles(page)
  check('disabled: local memory node is in results', titles.includes('fact_bitwarden'), titles.join(', '))
  check('disabled: no agent-memory call', memoryCalls === 0)
  check('disabled: no "via agent-memory" badge', (await page.getByText('via agent-memory').count()) === 0)
  await shot(page, '1-search-disabled-all-sources')

  await page.getByRole('button', { name: 'Memory', exact: true }).click()
  await page.waitForTimeout(900)
  titles = await resultTitles(page)
  check('disabled: excluding Memory hides memory nodes', !titles.some(t => t.startsWith('fact_') || t.startsWith('pattern_')), titles.join(', '))
  check('disabled: chats remain', titles.includes('Rotating Bitwarden secrets for deploys'))
  await shot(page, '2-search-memory-excluded')
  await context.close()
}

// 2. agent-memory enabled: hits merged by rank, deduped by key.
{
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 } })
  const page = await context.newPage()
  const requests = []
  await page.route(`${MEMORY_MCP}/api/searchMemories`, async route => {
    requests.push({ auth: route.request().headers().authorization, body: route.request().postDataJSON() })
    await route.fulfill({ json: memoryHits })
  })
  await page.goto(`${BASE}?memory=on`)
  await searchFor(page, 'bitwarden secrets')
  const titles = await resultTitles(page)
  check('enabled: agent-memory called with bearer token', requests.length > 0 && requests[0].auth === 'Bearer harness-token', JSON.stringify(requests[0] ?? {}))
  check('enabled: fact_bitwarden appears once (deduped by key)', titles.filter(t => t === 'fact_bitwarden').length === 1, titles.join(', '))
  check('enabled: remote-only hit is shown', titles.includes('remote_only_rotation_policy'))
  check('enabled: remote-only hit has no link and shows "ranked"',
    (await page.locator('a', { hasText: 'remote_only_rotation_policy' }).count()) === 0
      && (await page.locator('div.border-dashed', { hasText: 'ranked' }).count()) === 1)
  check('enabled: "via agent-memory" badges', (await page.getByText('via agent-memory').count()) === 2)
  await shot(page, '3-search-agent-memory-rank-merged')

  const before = requests.length
  await page.getByRole('button', { name: 'Memory', exact: true }).click()
  await page.waitForTimeout(900)
  const after = await resultTitles(page)
  check('enabled: excluding Memory skips agent-memory', requests.length === before, `${before} → ${requests.length}`)
  check('enabled: excluding Memory removes merged hits', !after.includes('remote_only_rotation_policy') && !after.includes('fact_bitwarden'), after.join(', '))
  await context.close()
}

await browser.close()
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('all browser checks passed')
