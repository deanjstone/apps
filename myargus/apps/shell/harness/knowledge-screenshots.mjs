// Phone screenshots of every section of the /knowledge module, in light and dark. The shell's own sign-in, More sheet and app switcher are
// not the module's. Run with the harness server up (`pnpm --filter @myargus/shell harness`):
//   node apps/shell/harness/knowledge-screenshots.mjs [screenshot-dir]
// 390x844 touch viewport, the default (Ocean) theme. Each page must also fit the viewport:
// a page wider than the phone fails the run. Fixture data only; Supabase and agent-memory
// are never contacted.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const BASE = process.env.HARNESS_URL ?? 'http://localhost:5175/knowledge'
const outDir = process.argv[2] ?? 'harness-screenshots'
mkdirSync(outDir, { recursive: true })

const VIEWPORT = { width: 390, height: 844 }
const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const PAGES = [
  { name: '01-search', hash: '/', query: '?memory=on', prepare: async (page) => {
    await page.route('https://agent-memory.harness.test/**', (route) => route.fulfill({ json: [] }))
    await page.getByPlaceholder('Search your conversations…').fill('bitwarden secrets')
    await page.waitForTimeout(900)
  } },
  { name: '03-entities', hash: '/entities', prepare: (page) => page.getByRole('link', { name: /Bitwarden/ }).waitFor() },
  { name: '04-live-notes', hash: '/live-notes', prepare: (page) => page.getByRole('link', { name: 'Sample Buddy feature ideas' }).waitFor() },
  { name: '06-settings', hash: '/settings', prepare: (page) => page.getByRole('heading', { name: 'Appearance' }).waitFor() },
  { name: '07-chat', hash: '/chat/claude:secrets', prepare: (page) => page.getByRole('heading', { level: 1, name: /Rotating Bitwarden/ }).waitFor() },
  { name: '08-entity', hash: '/entity/e-bitwarden', prepare: (page) => page.getByRole('heading', { level: 1, name: 'Bitwarden' }).waitFor() },
  { name: '09-live-note', hash: '/live-notes/n3', prepare: (page) => page.getByRole('heading', { level: 1, name: /Sample Buddy/ }).waitFor() },
  { name: '10-live-notes-empty', hash: '/live-notes', query: '?notes=empty', prepare: (page) => page.getByText('No live notes yet').waitFor() },
]

const browser = await chromium.launch()

for (const mode of ['light', 'dark']) {
  for (const { name, hash, query = '', prepare } of PAGES) {
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      colorScheme: mode,
    })
    const page = await context.newPage()
    let supabaseCalls = 0
    await page.route(/supabase\.co/, (route) => { supabaseCalls++; return route.abort() })
    await page.addInitScript((value) => localStorage.setItem('ds-theme', value), `ocean.${mode}`)
    await page.goto(`${BASE}${hash === '/' ? '' : hash}${query}`)
    await prepare(page)
    await page.waitForTimeout(300)

    const { scrollWidth, innerWidth, dark } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      dark: document.documentElement.classList.contains('dark'),
    }))
    check(`${name} (${mode}): themed ${mode}`, dark === (mode === 'dark'))
    check(`${name} (${mode}): no horizontal overflow`, scrollWidth <= innerWidth, `${scrollWidth} vs ${innerWidth}`)
    check(`${name} (${mode}): no Supabase request`, supabaseCalls === 0)
    // What the phone shows first, with the tab bar where it sits on the device.
    await page.screenshot({ path: path.join(outDir, `${name}-${mode}.png`) })
    // A page longer than the screen also gets its full length, without the fixed bars a full-page capture would drop mid-page.
    if (await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 4)) {
      await page.addStyleTag({ content: '[data-slot="app-shell-tabbar"],[data-slot="app-shell-status-fill"]{display:none!important}' })
      await page.screenshot({ path: path.join(outDir, `${name}-${mode}-full.png`), fullPage: true })
    }
    await context.close()
  }
}

await browser.close()
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('all screenshots taken')
