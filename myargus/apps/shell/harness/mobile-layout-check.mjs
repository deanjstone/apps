// Playwright evidence for issue: the shell's mobile layout at 390px.
//
//   node apps/shell/harness/mobile-layout-check.mjs <screenshot-dir>
//
// Starts the shell fixture harness itself (the dev server with Supabase swapped for a signed-in
// fake), then checks Home, More, Profile and a sub page in light and dark: two-column app tiles,
// the avatar link, no large tab-page heading, no switcher on a tab page, the colour mode under
// More, names-only switcher on sub pages, floating-card sheets, and a working sign out from
// Profile that lands on the sign-in page. Supabase is never contacted.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path, { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { webkit } from '@playwright/test'

const ROOT = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const OUT = process.argv[2]
if (!OUT) throw new Error('pass a screenshot directory')
mkdirSync(OUT, { recursive: true })

const PORT = 5175
const BASE = `http://localhost:${PORT}`

const waitForUrl = async (url, timeoutMs = 90_000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {
      // not up yet
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 400))
  }
  throw new Error(`${url} did not come up in ${timeoutMs / 1000}s`)
}

const server = spawn(
  path.join(ROOT, 'apps/shell/node_modules/.bin/vite'),
  ['--config', 'vite.harness.config.ts'],
  {
    cwd: path.join(ROOT, 'apps/shell'),
    env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=1536' },
    stdio: ['ignore', 'ignore', 'inherit'],
  },
)
await waitForUrl(`${BASE}/`)

let browser
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const isDark = (page) => page.evaluate(() => document.documentElement.classList.contains('dark'))
const tabBar = (page) => page.locator('[data-slot="app-shell-tabbar"]')
const header = (page) => page.locator('[data-slot="app-shell-header"]')

async function shot(page, scheme, name) {
  check(`${scheme} ${name}: no horizontal overflow`, (await overflow(page)) <= 0, `${await overflow(page)}px`)
  await page.screenshot({ path: path.join(OUT, `${scheme}-${name}.png`), fullPage: false })
}

async function openContext(browserInstance, scheme) {
  const context = await browserInstance.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: scheme,
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  page.errors = []
  page.supabaseCalls = 0
  page.on('pageerror', (error) => page.errors.push(error.message))
  await page.route(/supabase\.co/, (route) => {
    page.supabaseCalls += 1
    return route.abort()
  })
  return { context, page }
}

try {
  // WebKit, the iPhone browser engine, for the evidence shots.
  browser = await webkit.launch()

  for (const scheme of ['light', 'dark']) {
    const { context, page } = await openContext(browser, scheme)
    await page.goto(`${BASE}/?scenario=ok`)
    await page.locator('[data-slot="app-tile-grid"]').waitFor()

    check(`${scheme} home: follows the system colour scheme`, (await isDark(page)) === (scheme === 'dark'))
    check(`${scheme} home: four tabs and More on a phone`, (await tabBar(page).getByRole('link').count()) === 4 && (await tabBar(page).getByRole('button', { name: 'More' }).count()) === 1)
    check(`${scheme} home: the large Home title is hidden on a phone, header shows Home as the one h1`, (await page.locator('[data-slot="page-header-title"]').isVisible()) === false && (await page.getByRole('heading', { level: 1, name: 'Home' }).count()) === 1)
    check(`${scheme} home: the switch app menu is hidden on a tab page`, (await header(page).getByRole('button', { name: /myargus/i }).count()) === 0 && (await header(page).locator('[data-slot="app-switcher-name"]').textContent()) === 'myargus')
    check(`${scheme} home: small avatar links to Profile with the owner's initials`, (await header(page).getByRole('link', { name: 'Account: Harness owner' }).getAttribute('href')) === '/profile' && (await header(page).getByRole('link', { name: 'Account: Harness owner' }).textContent()) === 'HO')
    check(`${scheme} home: no Sign out in the top bar`, (await header(page).getByRole('button', { name: 'Sign out' }).count()) === 0)
    const grid = page.locator('[data-slot="app-tile-grid"]')
    const columns = await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length)
    const tiles = await grid.locator('[data-slot="app-tile-grid-link"]').count()
    const tileParts = await grid.locator('[data-slot="app-tile-grid-link"]').evaluateAll((links) =>
      links.map((link) => ({
        icon: Boolean(link.querySelector('[data-slot="app-tile-grid-icon"] svg')),
        name: link.querySelector('[data-slot="app-tile-grid-name"]')?.textContent ?? '',
        description: link.querySelector('[data-slot="app-tile-grid-description"]')?.textContent ?? '',
      })),
    )
    check(`${scheme} home: app tiles are two columns on a phone`, columns === 2, `${columns} columns`)
    check(`${scheme} home: every tile has an icon, a name and a description`, tiles >= 9 && tileParts.every((tile) => tile.icon && tile.name.length > 0 && tile.description.length > 0), `${tiles} tiles`)
    check(`${scheme} home: no page errors or Supabase calls`, page.errors.length === 0 && page.supabaseCalls === 0, [...page.errors].join('; '))
    await shot(page, scheme, 'home')

    // More: floating card, links, colour mode, no Profile.
    await tabBar(page).getByRole('button', { name: 'More' }).click()
    const more = page.getByRole('dialog')
    await more.waitFor()
    await page.waitForTimeout(300)
    const moreBox = await more.boundingBox()
    check(`${scheme} more: the sheet is a floating card inset from the screen edges`, moreBox !== null && moreBox.x >= 8 && moreBox.y + moreBox.height <= 844 - 8 && moreBox.x + moreBox.width <= 390 - 8, JSON.stringify(moreBox))
    check(`${scheme} more: has Settings under More and never Profile`, (await more.getByRole('link', { name: 'Settings' }).count()) === 1 && (await more.getByRole('link', { name: 'Profile' }).count()) === 0, (await more.getByRole('link').allTextContents()).join('|'))
    const mode = more.getByRole('group', { name: 'Colour mode' })
    check(`${scheme} more: Light, Dark and System sit under More`, (await mode.getByRole('button').allTextContents()).join('|') === 'Light|Dark|System')
    const modeHeights = await mode.getByRole('button').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height))
    check(`${scheme} more: the colour mode buttons are at least 44px tall`, modeHeights.every((height) => height >= 44), modeHeights.join(','))
    await shot(page, scheme, 'more')
    if (scheme === 'light') {
      await mode.getByRole('button', { name: 'Dark' }).click()
      check('light more: picking Dark switches the page and remembers it', (await isDark(page)) === true && (await page.evaluate(() => localStorage.getItem('ds-theme'))) === 'ocean.dark')
      await page.keyboard.press('Escape')
      await more.waitFor({ state: 'detached' })
    } else {
      await page.keyboard.press('Escape')
      await more.waitFor({ state: 'detached' })
    }

    // Profile from the avatar, and the local sign out that lands on the sign-in page.
    await page.goto(`${BASE}/`)
    await page.locator('[data-slot="app-tile-grid"]').waitFor()
    if (scheme === 'light') {
      // The mode switch above stored dark in the cookie and localStorage; clear both for the light shots.
      await context.clearCookies()
      await page.evaluate(() => { localStorage.removeItem('ds-theme') })
      await page.goto(`${BASE}/`)
      await page.locator('[data-slot="app-tile-grid"]').waitFor()
    }
    await header(page).getByRole('link', { name: 'Account: Harness owner' }).click()
    await page.getByRole('heading', { level: 1, name: 'Profile' }).waitFor()
    // The shell's page transition sweeps between routes; let it finish before the evidence shot.
    await page.waitForTimeout(1200)
    check(`${scheme} profile: avatar opens Profile with a back link to Home`, page.url().endsWith('/profile') && (await page.getByRole('link', { name: 'Back to Home' }).count()) === 1)
    await shot(page, scheme, 'profile')
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true })
    check(`${scheme} profile: Sign out lives on Profile`, (await signOut.count()) === 1)
    await signOut.click()
    await page.getByRole('button', { name: /passkey/i }).first().waitFor()
    check(`${scheme} profile: signing out returns to the sign-in page`, (await page.getByRole('heading', { level: 1 }).count()) === 1 && (await tabBar(page).count()) === 0)
    await context.close()

    // A sub page: back in the header and the names-only switcher, in a floating card.
    const sub = await openContext(browser, scheme)
    await sub.page.goto(`${BASE}/settings/passkeys?scenario=ok`)
    await sub.page.locator('[data-slot="card-list-item"]').first().waitFor()
    check(`${scheme} sub page: header has a back link to Settings`, (await header(sub.page).getByRole('link', { name: 'Back to Settings' }).getAttribute('href')) === '/settings')
    await shot(sub.page, scheme, 'subpage')
    await header(sub.page).getByRole('button', { name: /myargus/i }).click()
    const switcher = sub.page.getByRole('dialog')
    await switcher.waitFor()
    await sub.page.waitForTimeout(300)
    const switcherBox = await switcher.boundingBox()
    check(`${scheme} sub page: app switcher lists names only`, (await switcher.locator('[data-slot="app-switcher-list"] .size-8').count()) === 0 && (await switcher.getByRole('link', { name: 'Read' }).count()) === 1 && (await switcher.getByText('Read-later & article library').count()) === 0)
    check(`${scheme} sub page: the switcher sheet is a floating card`, switcherBox !== null && switcherBox.x >= 8 && switcherBox.y + switcherBox.height <= 844 - 8)
    await sub.context.close()
  }

  check('no browser errors on the run', failures.length === 0)
} finally {
  await browser?.close()
  server.kill('SIGTERM')
}

if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed: ${failures.join(', ')}`)
  process.exit(1)
}
console.log('all shell mobile layout checks passed')
