// Layout check for the Library card and filter row at phone width.
// Run with the harness server up (`pnpm --filter @myargus/reader harness`):
//   node apps/reader/harness/card-layout-check.mjs [screenshot-dir]
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const BASE = process.env.HARNESS_URL ?? 'http://localhost:5186/reader'
const outDir = process.argv[2] ?? 'card-layout-screenshots'
mkdirSync(outDir, { recursive: true })

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
const page = await context.newPage()
await page.route(/supabase\.co/, (route) => route.abort())
await page.goto(`${BASE}/?scenario=ok`)
await page.locator('[data-slot="card-list-item"]').first().waitFor()

const rows = await page.locator('[data-slot="card-list-item"]').evaluateAll((cards) =>
  cards.map((card) => {
    const title = card.querySelector('[data-slot="card-list-item-title"]')
    const branch = card.querySelector('[data-slot="card-list-item-branch"]')
    const titleBox = title.getBoundingClientRect()
    const branchBox = branch ? branch.getBoundingClientRect() : { width: 0 }
    return {
      text: title.textContent.trim(),
      titleWidth: Math.round(titleBox.width),
      branchWidth: Math.round(branchBox.width),
      titleEllipsis: getComputedStyle(title).textOverflow === 'ellipsis',
    }
  }),
)

check('six compact cards at 390 px', rows.length === 6, String(rows.length))
for (const row of rows) {
  check(`title not truncated: "${row.text.slice(0, 40)}"`, !row.titleEllipsis && row.titleWidth > 0)
  check(`title width >= details width: "${row.text.slice(0, 40)}"`, row.titleWidth >= row.branchWidth, `${row.titleWidth}px vs ${row.branchWidth}px`)
}

const tabs = page.locator('[data-slot="filter-row"] ul')
const mask = await tabs.evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage)
check('filter row has a right-edge fade', mask.includes('linear-gradient'), mask)

await page.screenshot({ path: path.join(outDir, 'library-390.png') })
await context.close()
await browser.close()

if (failures.length > 0) {
  console.log(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('all checks passed')
