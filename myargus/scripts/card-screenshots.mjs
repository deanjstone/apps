// issue (map issue): headless WebKit render check for the grouped two-row cards.
//
//   node scripts/card-screenshots.mjs --out <dir> [--root <checkout> --before] [--app shell,reader,...]
//
// For each app it starts that app's own fixture harness (the dev server with Supabase swapped for a
// signed-in fake, plus the fake hub or API where the app reads one), opens each list page in ONE
// WebKit page at a time at 390x844 (a phone, touch, light and dark), 320x844 and 1280x900, and
// writes a full-page PNG per page. For each page it checks that nothing scrolls sideways and, where
// the page draws card-list cards, that each is at least 44 px tall, inside the viewport and does not
// cut off any of its content.
// Exits non-zero on any failure. One app's server runs at a time and is stopped before the next.
//
// `--root` shoots another checkout (the "before" run on origin/main, with `--before`); it needs
// `pnpm install` done.
// Supabase, the hub and agent-memory are never contacted: any request to a supabase.co origin is
// aborted.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { webkit } from '@playwright/test'

// Registry URLs: the bash twin of links.ts, so this script never types a host.
const linkUrl = (...args) => execFileSync('bash', [resolve(fileURLToPath(import.meta.url), '../links.sh'), ...args], { encoding: 'utf8' }).trim()

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}
const ROOT = resolve(arg('root', fileURLToPath(new URL('../', import.meta.url))))
const OUT = arg('out')
if (!OUT) throw new Error('pass --out <dir>')
const ONLY = arg('app')?.split(',')
// `--before` shoots a checkout that has no cards yet: it waits for the page to settle instead of for
// a card, and reports the numbers without counting them as failures.
const BEFORE = process.argv.includes('--before')
mkdirSync(OUT, { recursive: true })

const APPS = [
  {
    name: 'briefings',
    servers: [
      { command: ['node', 'apps/shell/harness/briefings-fake-hub.mjs', '4180'], cwd: '.', url: 'http://127.0.0.1:4180/api/briefings' },
      { command: ['apps/shell/node_modules/.bin/vite', '--config', 'vite.harness.config.ts'], cwd: 'apps/shell', env: { VITE_BRIEFINGS_API_URL: 'http://127.0.0.1:4180/api' }, url: 'http://localhost:5175/briefings' },
    ],
    pages: [
      { name: 'briefing', url: 'http://localhost:5175/briefings', wait: 'text=Do today', cards: true },
      {
        name: 'days',
        url: 'http://localhost:5175/briefings',
        cards: true,
        prepare: async (page) => {
          await page.getByRole('heading', { level: 1, name: /Oct 2026/ }).waitFor()
          const days = page.getByRole('button', { name: 'Days' })
          if (await days.isVisible()) await days.click()
          await page.locator('nav[aria-label="Last 14 days"]').waitFor()
        },
      },
    ],
  },
  {
    name: 'jobs',
    servers: [
      { command: ['node', 'apps/shell/harness/jobs-fake-api.mjs', '4192'], cwd: '.', url: 'http://127.0.0.1:4192/jobs/roles' },
      { command: ['apps/shell/node_modules/.bin/vite', '--config', 'vite.harness.config.ts'], cwd: 'apps/shell', env: { VITE_JOBS_API_ORIGIN: 'http://127.0.0.1:4192' }, url: 'http://localhost:5175/jobs' },
    ],
    // Below md the roles are cards; at 1280 the table keeps its sortable columns.
    pages: [{ name: 'roles', url: 'http://localhost:5175/jobs', wait: 'text=Open roles', cards: (viewport) => viewport < 768 }],
  },
  {
    name: 'reader',
    servers: [{ command: ['apps/reader/node_modules/.bin/vite', '--config', 'vite.harness.config.ts'], cwd: 'apps/reader', url: 'http://localhost:5186/reader/' }],
    pages: [{ name: 'library', url: 'http://localhost:5186/reader/', wait: '[data-slot="card-list-item"]', cards: true }],
  },
  {
    name: 'knowledge',
    // A module of the shell, run through the shell's own harness.
    servers: [{ command: ['apps/shell/node_modules/.bin/vite', '--config', 'vite.harness.config.ts'], cwd: 'apps/shell', url: 'http://localhost:5175/knowledge' }],
    pages: [
      {
        name: 'search',
        url: 'http://localhost:5175/knowledge?memory=on',
        cards: true,
        prepare: async (page) => {
          await page.route('https://agent-memory.harness.test/**', (route) => route.fulfill({ json: [] }))
          await page.getByPlaceholder('Search your conversations…').fill('bitwarden secrets')
          await page.locator('[data-slot="card-list-item"]').first().waitFor()
        },
      },
      { name: 'entities', url: 'http://localhost:5175/knowledge/entities', wait: '[data-slot="card-list-item"]', cards: true },
      { name: 'live-notes', url: 'http://localhost:5175/knowledge/live-notes', wait: '[data-slot="card-list-item"]', cards: true },
      { name: 'chat', url: 'http://localhost:5175/knowledge/chat/claude:secrets', wait: 'h1', cards: false },
      { name: 'entity', url: 'http://localhost:5175/knowledge/entity/e-bitwarden', wait: '[data-slot="card-list-item"]', cards: true },
    ],
  },
  {
    name: 'shell',
    servers: [{ command: ['apps/shell/node_modules/.bin/vite', '--config', 'vite.harness.config.ts'], cwd: 'apps/shell', url: 'http://localhost:5175/' }],
    pages: [
      { name: 'passkeys', url: 'http://localhost:5175/settings/passkeys', wait: '[data-slot="card-list-item"]', cards: true },
    ],
  },
  {
    name: 'stockade',
    servers: [{ command: ['apps/stockade/node_modules/.bin/vite', '--config', 'harness/vite.config.ts'], cwd: 'apps/stockade', url: 'http://localhost:5176/' }],
    pages: ['items', 'products', 'lowstock', 'shopping', 'locations', 'categories'].map((section) => ({
      name: section,
      url: `http://localhost:5176/?scenario=ok#${section}`,
      wait: '[data-slot="card-list-item"]',
      cards: true,
    })),
  },
]

const VIEWPORTS = [
  ['390', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'light'],
  ['390-dark', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'dark'],
  ['320', { viewport: { width: 320, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'light'],
  ['1280', { viewport: { width: 1280, height: 900 } }, 'light'],
]

async function waitForUrl(url, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {
      // not up yet
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 500))
  }
  throw new Error(`${url} did not come up in ${timeoutMs / 1000}s`)
}

const startServer = async ({ command, cwd, env = {}, url }) => {
  const child = spawn(command[0].startsWith('apps/') ? join(ROOT, command[0]) : command[0], command.slice(1), {
    cwd: join(ROOT, cwd),
    env: { ...process.env, ...env, NODE_OPTIONS: '--max-old-space-size=1536' },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  child.once('error', (error) => {
    throw error
  })
  await waitForUrl(url)
  return child
}

let failures = 0
const browser = await webkit.launch()
try {
  for (const app of APPS) {
    if (ONLY && !ONLY.includes(app.name)) continue
    const running = []
    try {
      for (const server of app.servers) running.push(await startServer(server))
      for (const [viewportName, options, colorScheme] of VIEWPORTS) {
        for (const spec of app.pages) {
          const context = await browser.newContext({ ...options, colorScheme })
          const page = await context.newPage()
          await page.route(/supabase\.co/, (route) => route.abort())
          if (spec.route) await spec.route(page)
          try {
            await page.goto(spec.url)
            if (BEFORE) await page.waitForTimeout(3000)
            else if (spec.prepare) await spec.prepare(page)
            else await page.locator(spec.wait).first().waitFor({ timeout: 20_000 })
            await page.waitForTimeout(400)
            const expectCards = typeof spec.cards === 'function' ? spec.cards(options.viewport.width) : spec.cards
            const result = await page.evaluate(() => {
              // Only cards that are drawn: a view the page hides at this width has no layout box.
              const cards = [...document.querySelectorAll('[data-slot="card-list-item"]')].filter((card) => card.getClientRects().length > 0)
              return {
                cards: cards.length,
                short: cards.filter((card) => card.getBoundingClientRect().height < 44).length,
                overflow: document.documentElement.scrollWidth - window.innerWidth,
                wide: cards.filter((card) => card.getBoundingClientRect().right > window.innerWidth + 0.5).length,
                // A card cuts its overflow, so a second row that does not fit is hidden, not scrolled.
                clipped: cards.filter((card) => card.scrollWidth > card.clientWidth + 1).length,
              }
            })
            const ok = result.overflow <= 0 && result.short === 0 && result.wide === 0 && result.clipped === 0 && (BEFORE || !expectCards || result.cards > 0)
            if (!ok && !BEFORE) failures += 1
            console.log(`${ok ? 'ok  ' : 'FAIL'} ${app.name.padEnd(9)} ${viewportName.padEnd(8)} ${spec.name.padEnd(11)} cards=${result.cards} short=${result.short} wide=${result.wide} clipped=${result.clipped} overflow=${result.overflow}`)
            await page.screenshot({ path: join(OUT, `${app.name}-${spec.name}-${viewportName}.png`), fullPage: true })
          } catch (error) {
            failures += 1
            console.log(`FAIL ${app.name.padEnd(9)} ${viewportName.padEnd(8)} ${spec.name.padEnd(11)} ${error.message.split('\n')[0]}`)
          } finally {
            await context.close()
          }
        }
      }
    } finally {
      for (const child of running.reverse()) child.kill()
    }
  }
} finally {
  await browser.close()
}
console.log(failures === 0 ? 'card screenshots: pass' : `card screenshots: ${failures} failing`)
process.exit(failures === 0 ? 0 : 1)
