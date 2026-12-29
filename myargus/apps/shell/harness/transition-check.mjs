// Browser check for the shell's page transition. Run with the harness server up
// (`pnpm --filter @myargus/shell harness`):
//   node apps/shell/harness/transition-check.mjs [screenshot-dir]
// A sweep between pages on a phone viewport, and a plain cut when it cannot run (reduced motion,
// no WebGL). Press-to-paint is the click event's duration, which the browser measures from the
// press to the next paint (the INP measure); real-device INP is not covered. Supabase is never
// contacted: lib/supabase.ts is swapped for a fixture fake.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const BASE = process.env.HARNESS_URL ?? 'http://localhost:5175'
const outDir = process.argv[2] ?? 'harness-screenshots'
mkdirSync(outDir, { recursive: true })

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const browser = await chromium.launch()
const shot = (page, name) => page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true })

const PHONE = { width: 390, height: 844 }
const measure = async ({ name, contextOptions = {}, initScript }) => {
  const context = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true, ...contextOptions })
  if (initScript) await context.addInitScript(initScript)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route(/supabase\.co/, (route) => route.abort())
  await page.goto(`${BASE}/?scenario=ok`)
  await page.getByRole('link', { name: 'Briefings', exact: true }).waitFor()
  await page.evaluate(() => {
    window.__transition = { interaction: 0, routeAt: null, pressAt: null, sawCanvas: false }
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (entry.interactionId) window.__transition.interaction = Math.max(window.__transition.interaction, entry.duration)
    }).observe({ type: 'event', durationThreshold: 16, buffered: true })
    addEventListener('click', (event) => { window.__transition.pressAt = event.timeStamp }, true)
    new MutationObserver(() => {
      if (document.querySelector('canvas[aria-hidden="true"]')) window.__transition.sawCanvas = true
      if (location.pathname === '/briefings' && window.__transition.routeAt === null) window.__transition.routeAt = performance.now()
    }).observe(document.documentElement, { childList: true, subtree: true })
  })
  await page.getByRole('link', { name: 'Briefings', exact: true }).click()
  await page.waitForURL('**/briefings')
  await page.waitForTimeout(1500)
  const result = await page.evaluate(() => window.__transition)
  await shot(page, `13-transition-${name}`)
  await context.close()
  return { ...result, errors }
}

const sweep = await measure({ name: 'sweep' })
check('transition: press-to-paint under 200 ms on a phone viewport', sweep.interaction < 200, `${sweep.interaction.toFixed(0)} ms, new page ${(sweep.routeAt - sweep.pressAt).toFixed(0)} ms after the press, canvas ${sweep.sawCanvas ? 'drawn' : 'not drawn'}`)
  check('transition: the sweep plays on a phone viewport', sweep.sawCanvas)
check('transition: no page errors', sweep.errors.length === 0, sweep.errors.join('; '))

const reduced = await measure({ name: 'reduced-motion', contextOptions: { reducedMotion: 'reduce' } })
check('transition: reduced motion is a plain cut (no sweep canvas)', !reduced.sawCanvas, `route ${(reduced.routeAt - reduced.pressAt).toFixed(0)} ms after the press`)
check('transition: reduced motion reaches the page within 200 ms', reduced.routeAt - reduced.pressAt < 200)

const noWebgl = await measure({
  name: 'no-webgl',
  initScript: () => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      return /webgl/i.test(type) ? null : original.call(this, type, ...rest)
    }
  },
})
check('transition: no WebGL still reaches the page', noWebgl.routeAt !== null && noWebgl.errors.length === 0, noWebgl.errors.join('; '))

await browser.close()
if (failures.length > 0) {
  console.error(`${failures.length} browser check(s) failed`)
  process.exit(1)
}
console.log('all transition checks passed')
