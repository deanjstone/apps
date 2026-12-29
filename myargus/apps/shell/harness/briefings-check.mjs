// Browser check for the briefings module of the shell. Start the fake
// hub and the shell harness (Supabase swapped for a signed-in fake, see vite.harness.config.ts)
// pointed at it, then run this:
//   node apps/shell/harness/briefings-fake-hub.mjs 4180 &
//   VITE_BRIEFINGS_API_URL=http://127.0.0.1:4180/api pnpm --filter @myargus/shell harness &
//   node apps/shell/harness/briefings-check.mjs [screenshot-dir]
// The hub is briefings-fake-hub.mjs, an in-memory copy of the ops hub's briefings routes. The
// page runs cross-origin against it, with credentials, as it does against the real hub.
// The frame around the page (header, tabs, sidebar, app switcher) is the shell's and is checked by
// harness/check.mjs; this checks the module inside it. Desktop checks run at 1100px (sidebar);
// phone checks run at 390x844 in Ocean light and dark (the ds-theme cookie) and write
// phone-<state>-<light|dark>.png.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'


const PAGE_URL = process.env.BRIEFINGS_URL ?? 'http://localhost:5175/briefings'
const HUB_URL = process.env.FAKE_HUB_URL ?? 'http://127.0.0.1:4180'
const outDir = process.argv[2] ?? 'harness-screenshots'
mkdirSync(outDir, { recursive: true })

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const queue = async (state = 'pending') => (await (await fetch(`${HUB_URL}/api/corrections?state=${state}`)).json()).corrections
await fetch(`${HUB_URL}/__reset`, { method: 'POST' })

const browser = await chromium.launch()
const shot = (page, name) => page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true })

const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })
const page = await context.newPage()
const offSiteRequests = []
page.on('request', (request) => {
  const { host } = new URL(request.url())
  if (!['localhost:5175', '127.0.0.1:4180'].includes(host)) offSiteRequests.push(request.url())
})
const dayList = page.locator('nav[aria-label="Last 14 days"]')
const cardFor = (title) => page.locator('li', { hasText: title }).filter({ has: page.getByRole('button', { name: 'Edit' }) })

// 1. Today's briefing, action first.
await page.goto(PAGE_URL)
await page.getByRole('heading', { level: 1, name: /22 Oct 2026/ }).waitFor()
const sectionNames = (await page.locator('article > [data-slot="accordion"] > [data-slot="accordion-item"] > [data-slot="accordion-header"] > button').evaluateAll((nodes) => nodes.map((node) => node.textContent.match(/^(New memories|Problems|In flight|Flagged for a look|Overnight|News)/)?.[1]))).join(' | ')
check('order: do today first, then memories, problems, in flight, flagged, overnight, news', (await page.locator('article h2').first().textContent()) === 'Do today' && sectionNames === 'New memories | Problems | In flight | Flagged for a look | Overnight | News', sectionNames)
const todayItems = await page.locator('#do-today ol > li').allTextContents()
check('do today lists the needs-you steps and promotion cards, each with an action', todayItems.length === 5 && (await page.locator('#do-today a', { hasText: 'Approve on the hub' }).count()) === 2, `${todayItems.length} steps`)
check('do today shows done against left', (await page.locator('#do-today').getByText(/\d+ of \d+ done/).count()) === 1 && (await page.locator('#do-today [role="progressbar"]').count()) === 1)
check('the digest time is in the configured zone', (await page.getByText(/Digest built \d\d:\d\d/).count()) === 1)
check('the sections that need action start open, memories and the rest closed', (await page.locator('#memories > [data-slot="accordion-header"] > button').getAttribute('aria-expanded')) === 'false' && (await page.locator('#problems > [data-slot="accordion-header"] > button').getAttribute('aria-expanded')) === 'true' && (await page.locator('#overnight > [data-slot="accordion-header"] > button').getAttribute('aria-expanded')) === 'false')
check('memories summary shows 3 added', (await page.locator('#memories').getByText('3 added').count()) === 1)
await page.locator('#in-flight > [data-slot="accordion-header"] > button').click()
await page.getByRole('button', { name: /^Open PRs/ }).click()
check('ops item links to GitHub', (await page.getByRole('link', { name: 'issue Inbox ingest — rolling' }).getAttribute('href')) === 'https://github.com/example-owner/private-repo/pull/1')
await page.locator('#news > [data-slot="accordion-header"] > button').click()
check('news renders markdown (bold, link, ordered list), by topic', (await page.locator('article strong', { hasText: 'Claude 5.5' }).count()) === 1 && (await page.getByRole('link', { name: 'the release notes' }).count()) === 1 && (await page.locator('article ol li').count()) >= 2 && (await page.locator('#news [data-slot="accordion-item"]').count()) === 4)
await page.locator('#overnight > [data-slot="accordion-header"] > button').click()
await page.getByRole('button', { name: /^Sessions/ }).click()
check('sessions collapse to one row per title with a count', (await page.getByText('×60').count()) === 1 && (await page.getByText('×20').count()) === 1)
check('day list shows three days, today selected', (await dayList.locator('a').count()) === 3 && (await dayList.locator('a[aria-current="true"]').textContent()).includes('22 Oct'))
check('shell: the sidebar marks Briefings as the current section', (await page.locator('[data-slot="app-shell-sidebar"] a[aria-current="page"]').textContent()) === 'Briefings')
check('shell: one header, the shell\'s', (await page.getByRole('button', { name: 'Sign out' }).count()) === 1)
check('theme: follows the system, not forced dark', !(await page.evaluate(() => document.documentElement.classList.contains('dark'))) && (await page.evaluate(() => document.documentElement.dataset.theme)) === 'ocean')
await shot(page, '1-today')

// 2. Open New memories: kept by default with no Keep button; Delete queues a delete and reveals Keep to undo.
await page.locator('#memories > [data-slot="accordion-header"] > button').click()
check('three memories kept by default with no Keep button', (await page.locator('#memories').getByText('Kept', { exact: true }).count()) === 3 && (await page.locator('#memories').getByRole('button', { name: 'Keep' }).count()) === 0)
await cardFor('Self-hosted runs Ubuntu 22.04').getByRole('button', { name: 'Delete' }).click()
await cardFor('Self-hosted runs Ubuntu 22.04').getByText('Delete queued').first().waitFor()
await page.waitForFunction(() => !document.querySelector('button[disabled]'))
let pending = await queue()
check('delete: one correction in the queue', pending.length === 1, JSON.stringify(pending.map((c) => [c.memory_id, c.action])))
check('delete: it is the memory, the action, from the page', pending[0]?.memory_id === 'mem-wrong' && pending[0]?.action === 'delete' && pending[0]?.device === 'pwa' && pending[0]?.briefing_date === '2026-10-22' && pending[0]?.applied_at === null)
check('day list: no to-review count', !(await dayList.locator('a[aria-current="true"]').textContent()).includes('to review'))
await shot(page, '2-delete-queued')

// 3. Undo delete with Keep, then re-delete and Edit another memory.
await cardFor('Self-hosted runs Ubuntu 22.04').getByRole('button', { name: 'Keep' }).click()
await cardFor('Self-hosted runs Ubuntu 22.04').getByText('Kept', { exact: true }).first().waitFor()
check('undo delete hides Keep again', (await cardFor('Self-hosted runs Ubuntu 22.04').getByRole('button', { name: 'Keep' }).count()) === 0)
await cardFor('Self-hosted runs Ubuntu 22.04').getByRole('button', { name: 'Delete' }).click()
await cardFor('Self-hosted runs Ubuntu 22.04').getByText('Delete queued').first().waitFor()
await cardFor('Squash-merge own PRs once CI is green').getByRole('button', { name: 'Edit' }).click()
const save = page.getByRole('button', { name: 'Save edit' })
check('edit: cannot save empty', await save.isDisabled())
await page.getByRole('textbox', { name: /Replacement text for Squash-merge/ }).fill('Squash-merge own PRs only when CI is green and nothing is stacked on them.')
await shot(page, '3-edit-open')
await save.click()
await cardFor('Squash-merge own PRs once CI is green').getByText('Edit queued').first().waitFor()
pending = await queue()
check('edit queued beside the delete', pending.map((c) => `${c.memory_id}:${c.action}`).sort().join(',') === 'mem-squash:edit,mem-wrong:delete', pending.map((c) => `${c.memory_id}:${c.action}`).join(','))
check('edit carries its text', pending.find((c) => c.action === 'edit')?.text?.startsWith('Squash-merge own PRs only when CI is green'))
await shot(page, '4-all-decided')

// 4. A reload keeps the decisions; another day opens from the list.
await page.reload()
await page.getByRole('heading', { level: 1, name: /22 Oct 2026/ }).waitFor()
check('reload: summary shows 3 added and 2 queued', (await page.locator('#memories').getByText('3 added · 2 queued').count()) === 1)
check('reload: decisions persist', (await page.getByText('Delete queued').count()) === 1 && (await page.getByText('Edit queued').count()) === 1 && (await page.getByText('Awaiting review').count()) === 0)
await dayList.getByRole('link', { name: /21 Oct/ }).click()
await page.getByRole('heading', { level: 1, name: /21 Oct 2026/ }).waitFor()
check('other day: url carries the date', new URL(page.url()).search === '?date=2026-10-21')
// The open choice is remembered per section, so 22 Oct's tap already opened it here.
check('other day: the memory section stays open, as the owner left it', (await page.locator('#memories > [data-slot="accordion-header"] > button').getAttribute('aria-expanded')) === 'true')
check('other day: its memory shows its stored state', (await page.getByText('Kept').count()) === 1)
await shot(page, '5-previous-day')

// 5. Phone: 390x844, Ocean light and dark. Every state, no sideways scroll.
await context.close()
for (const mode of ['light', 'dark']) {
  await fetch(`${HUB_URL}/__reset`, { method: 'POST' })
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await phone.addCookies([{ name: 'ds-theme', value: `ocean.${mode}`, url: PAGE_URL }])
  const mobile = await phone.newPage()
  const phoneShot = (name) => mobile.screenshot({ path: path.join(outDir, `phone-${name}-${mode}.png`), fullPage: true })
  const noSidewaysScroll = () => mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  const phoneDays = mobile.locator('nav[aria-label="Last 14 days"]')

  await mobile.goto(PAGE_URL)
  await mobile.getByRole('heading', { level: 1, name: /22 Oct 2026/ }).waitFor()
  check(`${mode} phone: theme applied from the cookie`, (await mobile.evaluate(() => document.documentElement.classList.contains('dark'))) === (mode === 'dark'))
  check(`${mode} phone: the sidebar is hidden`, !(await mobile.locator('[data-slot="app-shell-sidebar"]').isVisible()))
  check(`${mode} phone: no sideways scroll on the briefing`, await noSidewaysScroll())
  await phoneShot('briefing')
  await mobile.screenshot({ path: path.join(outDir, `phone-first-screen-${mode}.png`) })
  const todayBox = await mobile.locator('#do-today').boundingBox()
  const firstSection = await mobile.locator('#memories').boundingBox()
  check(`${mode} phone: Do today starts inside the first screen`, todayBox !== null && todayBox.y < 400, JSON.stringify(todayBox))
  check(`${mode} phone: the first action is reachable without scrolling`, (await mobile.locator('#do-today ol a').first().boundingBox())?.y < 844)
  const closedHeight = await mobile.evaluate(() => document.documentElement.scrollHeight)
  console.log(`INFO ${mode} phone: page height ${closedHeight}px (${(closedHeight / 844).toFixed(1)} screens), first section at ${Math.round(firstSection?.y ?? 0)}px`)
  const bar = mobile.getByRole('navigation', { name: 'Jump to a section' })
  await mobile.evaluate(() => window.scrollTo(0, 1500))
  check(`${mode} phone: the jump bar stays on screen while scrolling`, (await bar.boundingBox())?.y < 120)
  await bar.getByRole('link', { name: /News/ }).click()
  await mobile.waitForTimeout(300)
  check(`${mode} phone: the News chip opens the section and scrolls to it`, (await mobile.locator('#news > [data-slot="accordion-header"] > button').getAttribute('aria-expanded')) === 'true')
  await phoneShot('news-open')
  await mobile.reload()
  await mobile.getByRole('heading', { level: 1, name: /22 Oct 2026/ }).waitFor()
  check(`${mode} phone: the open section is remembered after a reload`, (await mobile.locator('#news > [data-slot="accordion-header"] > button').getAttribute('aria-expanded')) === 'true')
  await mobile.locator('#news > [data-slot="accordion-header"] > button').click()
  await mobile.evaluate(() => window.scrollTo(0, 0))

  await mobile.locator('#memories > [data-slot="accordion-header"] > button').click()
  await mobile.getByRole('button', { name: 'Edit' }).first().click()
  await mobile.getByRole('textbox', { name: /Replacement text/ }).fill('Use pnpm for personal projects, npm only for other people\'s repos.')
  check(`${mode} phone: no sideways scroll with the editor open`, await noSidewaysScroll())
  await phoneShot('edit-open')
  await mobile.getByRole('button', { name: 'Cancel' }).click()

  const view = mobile.getByRole('group', { name: 'View' })
  await view.getByRole('button', { name: 'Days' }).click()
  await phoneDays.waitFor()
  check(`${mode} phone: the Days control shows the 14-day list`, (await phoneDays.isVisible()) && (await view.getByRole('button', { name: 'Days' }).getAttribute('aria-pressed')) === 'true' && new URL(mobile.url()).hash === '')
  await phoneShot('days')
  await phoneDays.getByRole('link', { name: /21 Oct/ }).click()
  await mobile.getByRole('heading', { level: 1, name: /21 Oct 2026/ }).waitFor()
  check(`${mode} phone: picking a day returns to the briefing and keeps the date query`, new URL(mobile.url()).search === '?date=2026-10-21' && (await view.getByRole('button', { name: 'Briefing' }).getAttribute('aria-pressed')) === 'true')
  await mobile.goBack()
  await mobile.getByRole('heading', { level: 1, name: /22 Oct 2026/ }).waitFor()
  check(`${mode} phone: back returns to the latest day`, new URL(mobile.url()).search === '')
  await phone.close()

  // No briefing yet, and the API not accepting the session.
  const empty = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await empty.addCookies([{ name: 'ds-theme', value: `ocean.${mode}`, url: PAGE_URL }])
  const emptyPage = await empty.newPage()
  await emptyPage.route(/127\.0\.0\.1:4180\/api\/briefings$/, (route) => route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': 'http://localhost:5175', 'Access-Control-Allow-Credentials': 'true', 'Content-Type': 'application/json' }, body: '{"briefings":[]}' }))
  await emptyPage.goto(PAGE_URL)
  await emptyPage.getByText('No briefings yet').waitFor()
  check(`${mode} phone: empty page when the hub has no briefings`, (await emptyPage.getByRole('heading', { level: 1, name: 'Briefings' }).count()) === 1 && (await emptyPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)))
  await emptyPage.screenshot({ path: path.join(outDir, `phone-empty-${mode}.png`), fullPage: true })
  await empty.close()

  const denied = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await denied.addCookies([{ name: 'ds-theme', value: `ocean.${mode}`, url: PAGE_URL }])
  const deniedPage = await denied.newPage()
  await deniedPage.route(/127\.0\.0\.1:4180\/api\/briefings/, (route) => route.fulfill({ status: 403, headers: { 'Access-Control-Allow-Origin': 'http://localhost:5175', 'Access-Control-Allow-Credentials': 'true', 'Content-Type': 'application/json' }, body: '{"error":"access denied"}' }))
  await deniedPage.goto(PAGE_URL)
  await deniedPage.getByRole('alert').first().waitFor()
  check(`${mode} phone: the Access hint shows`, (await deniedPage.getByRole('alert').first().textContent()).includes('Cloudflare Access') && (await deniedPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)))
  await deniedPage.screenshot({ path: path.join(outDir, `phone-access-denied-${mode}.png`), fullPage: true })
  await denied.close()
}

check('no requests beyond the page and the hub', offSiteRequests.length === 0, offSiteRequests.join(', '))
await browser.close()

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nall checks passed')
