// Browser check for the live-notes pages. Run with the harness server up
// (`pnpm --filter @myargus/shell harness`):
//   node apps/shell/harness/knowledge-live-notes-check.mjs [screenshot-dir]
// The pages and data layer are the real ones; lib/supabase.ts is swapped for an
// in-memory table, and any request to a supabase.co origin fails the run.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const BASE = process.env.HARNESS_URL ?? 'http://localhost:5175/knowledge'
const outDir = process.argv[2] ?? 'harness-screenshots'
mkdirSync(outDir, { recursive: true })

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const browser = await chromium.launch()
const shot = (page, name) => page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true })

async function openPage(hash, query = '') {
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 } })
  const page = await context.newPage()
  page.supabaseCalls = 0
  await page.route(/supabase\.co/, (route) => { page.supabaseCalls++; return route.abort() })
  await page.goto(`${BASE}${hash === '/' ? '' : hash}${query}`)
  return { context, page }
}

// 1. List: every note with its status badge, cadence and last run.
{
  const { context, page } = await openPage('/live-notes')
  await page.getByRole('link', { name: 'Sample Buddy feature ideas' }).waitFor()
  const rowText = async (title) => (await page.getByRole('link', { name: title }).locator('xpath=ancestor::*[@data-slot="card-list-item"]').innerText()).replace(/\s+/g, ' ')
  check('list: five notes', (await page.locator('[data-slot="card-list-item"]').count()) === 5)
  check('list: newest first', (await page.locator('[data-slot="card-list-item"]').first().innerText()).includes('Passkey rollout notes'))
  check('list: active', (await rowText('Argus memory system: open threads')).includes('Active'))
  check('list: failing', (await rowText('Reading list mentions')).includes('Failing'))
  check('list: paused', (await rowText('Self-hosted hardware decisions')).includes('Paused'))
  check('list: auto-paused', (await rowText('Sample Buddy feature ideas')).includes('Auto-paused'))
  check('list: waiting for first run', (await rowText('Passkey rollout notes')).includes('Waiting for first run'))
  check('list: cadence and last run', (await rowText('Argus memory system: open threads')).includes('every day · last run 3h ago'), await rowText('Argus memory system: open threads'))
  await shot(page, '1-list')

  // 2. Pause then resume from the list.
  const rowOf = (title) => page.getByRole('link', { name: title }).locator('xpath=ancestor::*[@data-slot="card-list-item"]')
  await rowOf('Argus memory system: open threads').getByRole('button', { name: 'Pause' }).click()
  await rowOf('Argus memory system: open threads').getByRole('button', { name: 'Resume' }).waitFor()
  check('list: pause moves the note to Paused', (await rowText('Argus memory system: open threads')).includes('Paused'))
  await rowOf('Sample Buddy feature ideas').getByRole('button', { name: 'Resume' }).click()
  await rowOf('Sample Buddy feature ideas').getByRole('button', { name: 'Pause' }).waitFor()
  check('list: resume clears auto-pause', (await rowText('Sample Buddy feature ideas')).includes('Active'))

  // 3. Delete asks first.
  page.once('dialog', (dialog) => dialog.dismiss())
  await page.getByRole('link', { name: 'Passkey rollout notes' }).locator('xpath=ancestor::*[@data-slot="card-list-item"]').getByRole('button', { name: 'Delete' }).click()
  check('list: declined delete keeps the note', (await page.locator('[data-slot="card-list-item"]').count()) === 5)
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('link', { name: 'Passkey rollout notes' }).locator('xpath=ancestor::*[@data-slot="card-list-item"]').getByRole('button', { name: 'Delete' }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-slot="card-list-item"]').length === 4)
  check('list: accepted delete removes the note', true)
  check('list: no Supabase request', page.supabaseCalls === 0)
  await context.close()
}

// 4. Detail of an auto-paused note: friendly line, raw error expandable, resume and run now.
{
  const { context, page } = await openPage('/live-notes/n3')
  await page.getByRole('heading', { name: 'Sample Buddy feature ideas' }).waitFor()
  const text = await page.locator('body').innerText()
  check('detail: auto-paused badge', text.includes('Auto-paused'))
  check('detail: friendly error line', text.includes('The last run took too long and was stopped.'))
  const raw = page.locator('details pre')
  check('detail: raw error hidden until expanded', !(await raw.isVisible()))
  await page.getByText('Show raw error').click()
  check('detail: raw error expands', (await raw.innerText()).includes('LiveNoteRefreshExecutor timed out'))
  const runNow = page.getByRole('button', { name: 'Run now' })
  check('detail: run now is offered (the shell harness configures agent-engine)', !(await runNow.isDisabled()))
  await shot(page, '2-detail-auto-paused')

  await page.getByRole('button', { name: 'Resume' }).click()
  await page.getByRole('button', { name: 'Pause' }).waitFor()
  const resumed = await page.locator('body').innerText()
  check('detail: resume makes the note active', resumed.includes('Active') && !resumed.includes('Auto-paused after 3 failed runs'))
  check('detail: resume keeps lastError visible until a run clears it', resumed.includes('Earlier error, cleared by the next successful run'))

  // 5. Edit.
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Title').fill('Sample ideas')
  await page.getByLabel('Cadence').selectOption('60')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('heading', { name: 'Sample ideas' }).waitFor()
  check('detail: edit saves title and cadence', (await page.locator('body').innerText()).includes('every hour'))
  check('detail: no Supabase request', page.supabaseCalls === 0)
  await context.close()
}

// 6. Create form: derived editable title, cadence presets, run now offered.
{
  const { context, page } = await openPage('/live-notes')
  await page.getByRole('button', { name: 'New note' }).click()
  await page.getByLabel('Objective').fill('Keep a digest of every deploy decision I made. Include why.')
  check('create: title derived from the objective', (await page.getByLabel('Title').inputValue()) === 'Keep a digest of every deploy decision I made')
  const presets = await page.getByLabel('Cadence').locator('option').allTextContents()
  check('create: four cadence presets', presets.join(',') === 'Hourly,Every 12 hours,Daily,Weekly', presets.join(','))
  const runNow = page.getByRole('checkbox', { name: 'Run now after creating' })
  check('create: run now offered and enabled (the shell harness configures agent-engine)', (await runNow.getAttribute('aria-disabled')) !== 'true')
  await shot(page, '3-create-form')

  await page.getByLabel('Title').fill('Deploy decisions')
  await page.getByLabel('Cadence').selectOption('10080')
  await page.getByRole('button', { name: 'Create note' }).click()
  await page.getByRole('link', { name: 'Deploy decisions' }).waitFor()
  const created = (await page.locator('[data-slot="card-list-item"]').first().innerText()).replace(/\s+/g, ' ')
  check('create: new note is first, waiting for its first run, weekly', created.includes('Deploy decisions') && created.includes('Waiting for first run') && created.includes('every 7d'), created)
  check('create: no Supabase request', page.supabaseCalls === 0)
  await context.close()
}

// 7. Empty state.
{
  const { context, page } = await openPage('/live-notes', '?notes=empty')
  await page.getByText('No live notes yet').waitFor()
  check('empty: explains what a live note is', true)
  await shot(page, '4-empty')
  await context.close()
}

await browser.close()
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed: ${failures.join('; ')}`)
  process.exit(1)
}
console.log('\nAll checks passed.')
