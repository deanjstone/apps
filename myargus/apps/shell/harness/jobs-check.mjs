// Browser check for the jobs module of the shell.
// Start the fake API and the shell harness server, then:
//   node apps/shell/harness/jobs-fake-api.mjs 4192 &
//   VITE_JOBS_API_ORIGIN=http://127.0.0.1:4192 pnpm --filter @myargus/shell harness &
//   node apps/shell/harness/jobs-check.mjs [screenshot-dir]
// Supabase is faked (src/harness/fakes/supabase.ts, signed in) and any request to a supabase.co
// origin fails the run. Desktop checks run at 1680px (table and detail side by side) and 1280px
// (detail under the table), phone checks at 390x844, Ocean light and dark.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const PAGE = process.env.JOBS_URL ?? 'http://localhost:5175/jobs'
const API = process.env.FAKE_API_URL ?? 'http://127.0.0.1:4192'
const outDir = process.argv[2] ?? 'harness-screenshots'
mkdirSync(outDir, { recursive: true })

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const setMode = (mode) => fetch(`${API}/__scenario`, { method: 'POST', body: JSON.stringify({ mode }) })
const browser = await chromium.launch()

async function open(mode, { viewport = { width: 1680, height: 900 }, scheme = 'light', query = '' } = {}) {
  await setMode(mode)
  const context = await browser.newContext({ viewport, colorScheme: scheme })
  const page = await context.newPage()
  const supabaseCalls = []
  await page.route(/supabase\.co/, (route) => { supabaseCalls.push(route.request().url()); return route.abort() })
  await page.goto(`${PAGE}${query}`)
  return { context, page, supabaseCalls }
}
const shot = (page, name) => page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true })
const titles = (page) => page.locator('tbody tr td:first-child button').allTextContents()
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

// 1. Table: default order, columns, no Supabase traffic.
{
  const { context, page, supabaseCalls } = await open('ok')
  await page.getByRole('table').waitFor()
  check('table: five open roles, closing date ascending', (await titles(page)).join(' | ') === [
    'ICT Support Manager: Service Desk', 'Senior Data Platform Engineer (AI enablement)', "Assistant Director, Digital Services", 'Industry Intelligence Analyst', 'Machine Learning Operations Lead',
  ].join(' | '), (await titles(page)).join(' | '))
  check('table: Closes column is sorted ascending', (await page.getByRole('columnheader', { name: 'Closes' }).getAttribute('aria-sort')) === 'ascending')
  check('table: days left shown', (await page.getByText('1 day left').count()) === 1 && (await page.getByText('5 days left').count()) === 1)
  check('table: unscored role says so', (await page.getByText('Not scored').count()) === 1)
  check('table: listing links open jobs.example.invalid', (await page.getByRole('link', { name: /Open the listing for/ }).first().getAttribute('href')).startsWith('https://jobs.example.invalid/'))
  check('table: heading and count', (await page.getByRole('heading', { level: 1, name: 'Open roles' }).count()) === 1 && (await page.getByText(/5 open roles · listed as of/).count()) === 1)
  check('shell: sidebar lists Jobs, current', (await page.locator('[data-slot="app-shell-sidebar"] a[aria-current="page"]').textContent()) === 'Jobs')
  check('theme: follows the system, not forced dark', !(await page.evaluate(() => document.documentElement.classList.contains('dark'))))
  check('no Supabase request', supabaseCalls.length === 0, supabaseCalls.join(','))
  await shot(page, '1-table')

  // 2. Sorting.
  await page.getByRole('button', { name: 'Fit' }).click()
  check('sort: Fit puts the best first, unscored last', (await titles(page))[0].startsWith('Senior Data Platform') && (await titles(page)).at(-1) === 'Industry Intelligence Analyst', (await titles(page)).join(' | '))
  await page.getByRole('button', { name: 'Agency' }).click()
  check('sort: Agency A to Z', (await titles(page))[0].startsWith('Senior Data Platform'), (await titles(page)).join(' | '))
  await page.getByRole('button', { name: 'Closes' }).click()
  check('sort: Closes restores nearest first', (await titles(page))[0] === 'ICT Support Manager: Service Desk')

  // 3. Detail.
  await page.getByRole('button', { name: 'Senior Data Platform Engineer (AI enablement)' }).click()
  const pane = page.getByRole('region', { name: 'Role detail' })
  await pane.getByRole('heading', { name: 'Fit: 5/5' }).waitFor()
  check('detail: note headings and lists render', (await pane.getByRole('heading', { name: 'Response gathering' }).count()) === 1 && (await pane.locator('ol li').count()) === 3 && (await pane.locator('ul li').count()) === 5)
  check('detail: frontmatter is not shown', (await pane.getByText('work/job-discovery').count()) === 0)
  check('detail: listing callout is folded', (await pane.locator('details').count()) === 1 && !(await pane.locator('details').getAttribute('open')))
  check('detail: synced time in UTC', /Synced .* UTC/.test(await pane.textContent()), (await pane.getByText(/^Synced/).textContent()))
  check('detail: role is in the URL', page.url().endsWith('?role=a05000000000000001'))
  await pane.locator('summary').click()
  await shot(page, '2-detail')
  await context.close()
}

// 3b. A 1280px laptop: every column fits, with the detail under the table.
{
  const { context, page } = await open('ok', { viewport: { width: 1280, height: 900 } })
  await page.getByRole('table').waitFor()
  const clipped = await page.locator('[data-slot="table-container"]').evaluate((el) => el.scrollWidth - el.clientWidth)
  check('1280px: the table shows every column without scrolling', clipped <= 0, `${clipped}px clipped`)
  await page.getByRole('button', { name: 'ICT Support Manager: Service Desk' }).click()
  await page.getByRole('region', { name: 'Role detail' }).getByRole('heading', { name: /Fit: \d\/5/ }).waitFor()
  await shot(page, '2b-laptop-detail')
  await context.close()
}

// 4. Deep link to a role.
{
  const { context, page } = await open('ok', { query: '?role=a05000000000000002' })
  await page.getByRole('region', { name: 'Role detail' }).getByRole('heading', { name: 'Fit: 4/5' }).waitFor()
  check('deep link: the role in the URL opens', true)
  await context.close()
}

// 5. Empty.
{
  const { context, page } = await open('empty')
  await page.getByText('No open roles').first().waitFor()
  check('empty: says there are no open roles, no table', (await page.getByRole('table').count()) === 0)
  await shot(page, '3-empty')
  await context.close()
}

// 6. Error, then recovery.
{
  const { context, page } = await open('error')
  const alert = page.getByRole('alert')
  await alert.waitFor()
  check('error: names the failure', (await alert.textContent()).includes("Couldn't load roles") && (await alert.textContent()).includes('502'))
  await shot(page, '4-error')
  await setMode('ok')
  await alert.getByRole('button', { name: 'Try again' }).click()
  await page.getByRole('table').waitFor()
  check('error: try again recovers', (await titles(page)).length === 5)
  await context.close()
}

// 7. Detail error.
{
  const { context, page } = await open('detail-error')
  await page.getByRole('table').waitFor()
  await page.getByRole('button', { name: 'ICT Support Manager: Service Desk' }).click()
  await page.getByRole('region', { name: 'Role detail' }).getByRole('alert').waitFor()
  check('detail error: shown in the pane, table stays', (await page.getByRole('table').count()) === 1)
  await shot(page, '5-detail-error')
  await context.close()
}

// 8. Phone, light and dark.
for (const scheme of ['light', 'dark']) {
  const { context, page } = await open('ok', { viewport: { width: 390, height: 844 }, scheme })
  // Below md the roles are stacked cards, not the table.
  await page.locator('[data-slot="card-list-item"]').first().waitFor()
  check(`phone ${scheme}: roles are cards, not a table`, (await page.getByRole('table').count()) === 0)
  check(`phone ${scheme}: page does not scroll sideways`, (await overflow(page)) <= 0, `${await overflow(page)}px`)
  check(`phone ${scheme}: dark follows the system`, (await page.evaluate(() => document.documentElement.classList.contains('dark'))) === (scheme === 'dark'))
  await shot(page, `phone-cards-${scheme}`)
  await page.getByRole('button', { name: 'ICT Support Manager: Service Desk' }).click()
  await page.getByRole('region', { name: 'Role detail' }).getByRole('heading', { name: 'Fit: 3/5' }).waitFor().catch(() => {})
  await page.getByRole('region', { name: 'Role detail' }).getByRole('heading', { name: /Fit: \d\/5/ }).waitFor()
  check(`phone ${scheme}: detail sits under the cards, no sideways scroll`, (await overflow(page)) <= 0, `${await overflow(page)}px`)
  await shot(page, `phone-detail-${scheme}`)
  await context.close()
}

await browser.close()
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed: ${failures.join('; ')}`)
  process.exit(1)
}
console.log('\nAll checks passed.')
