// Browser check for the reader harness. Run with the harness server up
// (`pnpm --filter @myargus/reader harness`):
//   node apps/reader/harness/check.mjs [screenshot-dir]
// Supabase is never contacted: lib/supabase.ts is swapped for a fixture fake, and any
// request to a supabase.co origin fails the run.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const BASE = process.env.HARNESS_URL ?? 'http://localhost:5186/reader'
const outDir = process.argv[2] ?? 'harness-screenshots'
mkdirSync(outDir, { recursive: true })

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const PHONE = { width: 390, height: 844 }
const browser = await chromium.launch()

async function openPage(scenario, pathname, { scheme = 'light', viewport = PHONE, readingTheme } = {}) {
  // A phone: touch input, so `(hover: none)` and the card actions show without hover.
  const context = await browser.newContext({ viewport, colorScheme: scheme, hasTouch: true, isMobile: true })
  if (readingTheme) {
    await context.addCookies([{ name: 'ds-reading-theme', value: readingTheme, url: new URL(BASE).origin }])
  }
  const page = await context.newPage()
  page.supabaseCalls = 0
  await page.route(/supabase\.co/, (route) => { page.supabaseCalls++; return route.abort() })
  await page.goto(`${BASE}${pathname}?scenario=${scenario}`)
  return { context, page }
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
async function shot(page, scheme, name) {
  check(`${scheme} ${name}: no horizontal overflow`, (await overflow(page)) <= 0, `${await overflow(page)}px`)
  await page.screenshot({ path: path.join(outDir, `${scheme}-${name}.png`), fullPage: false })
}
const isDark = (page) => page.evaluate(() => document.documentElement.classList.contains('dark'))
const readingThemeOf = (page) => page.evaluate(() => document.documentElement.getAttribute('data-reading-theme'))
const filterRow = (page) => page.locator('[data-slot="filter-row"]')
const filter = (page, name) => filterRow(page).getByRole('list', { name: 'Filter articles' }).getByRole('button', { name, exact: true })
const tabBar = (page) => page.locator('[data-slot="app-shell-tabbar"]')
const READING_BACKGROUNDS = {
  light: 'rgb(255, 255, 255)',
  sepia: 'rgb(246, 239, 221)',
  dark: 'rgb(36, 33, 30)',
  night: 'rgb(0, 0, 0)',
}

async function swipe(page, locator, direction) {
  const box = await locator.boundingBox()
  const y = Math.round(box.y + box.height / 2)
  const startX = Math.round(direction === 'left' ? box.x + box.width - 24 : box.x + 24)
  const endX = direction === 'left' ? startX - 96 : startX + 96
  const client = await page.context().newCDPSession(page)
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: startX, y }] })
  for (let step = 1; step <= 8; step++) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: Math.round(startX + ((endX - startX) * step) / 8), y }],
    })
    await page.waitForTimeout(10)
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await client.detach()
}

for (const scheme of ['light', 'dark']) {
  // Library: the shell frame, four filters, six unread cards.
  {
    const { context, page } = await openPage('ok', '/', { scheme })
    await page.getByRole('heading', { level: 1, name: 'Library' }).waitFor()
    await page.locator('[data-slot="card-list-item"]').first().waitFor()
    check(`${scheme}: follows the system colour scheme`, (await isDark(page)) === (scheme === 'dark'))
    check(`${scheme}: Ocean is the default theme`, (await page.evaluate(() => document.documentElement.dataset.theme)) === 'ocean')
    check(`${scheme}: the reading theme defaults to light on the whole app`, (await readingThemeOf(page)) === 'light')
    check(`${scheme}: no sticky library bar, a shell header instead`, (await page.locator('[data-slot="app-shell-header"]').count()) === 1)
    check(`${scheme}: one section, so no tab bar, and Settings opens from the header`, (await tabBar(page).count()) === 0 && (await page.locator('[data-slot="app-shell-header"]').getByRole('link', { name: 'Settings' }).count()) === 1)
    check(`${scheme}: Sign out is not in the reader top bar`, (await page.locator('[data-slot="app-shell-header"]').getByRole('button', { name: 'Sign out' }).count()) === 0)
    check(`${scheme}: the top left is a Library title menu, with no big Library heading on a phone`, (await page.getByRole('button', { name: 'Library', exact: true }).count()) === 1 && (await page.locator('[data-slot="page-header-title"]').isVisible()) === false)
    check(`${scheme}: six unread articles as compact one-line cards`, (await page.locator('[data-slot="card-list-item"]').count()) === 6 && (await page.locator('[data-slot="card-list-item"][data-compact="true"]').count()) === 6, String(await page.locator('[data-slot="card-list-item"]').count()))
    check(`${scheme}: one h1`, (await page.getByRole('heading', { level: 1 }).count()) === 1)
    await shot(page, scheme, 'library')

    // Filters and search.
    await filter(page, 'Favorites').click()
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="card-list-item"]').length === 2)
    check(`${scheme}: Favorites shows the two favourites`, true)
    await filter(page, 'Archive').click()
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="card-list-item"]').length === 1)
    check(`${scheme}: Archive shows the archived article`, true)
    await filter(page, 'Read').click()
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="card-list-item"]').length === 1)
    check(`${scheme}: Read shows the finished article`, true)
    await filter(page, 'Unread').click()
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="card-list-item"]').length === 6)
    await page.getByRole('button', { name: 'Search saved articles' }).click()
    let searchBox = page.getByRole('searchbox', { name: 'Search saved articles' })
    await searchBox.fill('passkeys')
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="card-list-item"]').length === 1)
    check(`${scheme}: search narrows to one result`, (await searchBox.inputValue()) === 'passkeys')
    await page.getByRole('button', { name: 'Close search' }).click()
    const chip = filterRow(page).getByRole('button', { name: 'Search saved articles: passkeys' })
    check(`${scheme}: the active search stays visible as a chip in the filter row`, (await chip.count()) === 1)
    await chip.click()
    searchBox = page.getByRole('searchbox', { name: 'Search saved articles' })
    await searchBox.fill('zzzz nothing')
    await page.getByText('No results found').waitFor()
    await shot(page, scheme, 'search-empty')
    await page.getByRole('button', { name: 'Clear search' }).click()
    await page.getByRole('button', { name: 'Close search' }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="card-list-item"]').length === 6)

    // Save dialog from the round plus button, bottom right.
    const saveButton = page.getByRole('button', { name: 'Save article' })
    check(`${scheme}: Save article is the round plus button`, (await saveButton.count()) === 1 && (await saveButton.evaluate((el) => el.classList.contains('rounded-full'))))
    await saveButton.click()
    await page.getByRole('dialog').waitFor()
    check(`${scheme}: save dialog opens`, (await page.getByRole('dialog').getByRole('textbox').count()) === 1)
    await shot(page, scheme, 'save-dialog')
    await page.getByRole('button', { name: 'Cancel' }).click()

    // Swipe the first card left to archive it.
    await swipe(page, page.locator('[data-slot="card-list-entry"]').first(), 'left')
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="card-list-item"]').length === 5)
    check(`${scheme}: swiping a card left archives it`, true)
    check('no Supabase network calls', page.supabaseCalls === 0)
    await context.close()
  }

  // Article drill-down.
  {
    const { context, page } = await openPage('ok', '/', { scheme })
    await page.locator('[data-slot="card-list-item"]').first().waitFor()
    await page.getByRole('link', { name: /Why small tools outlive big platforms/ }).click()
    await page.getByRole('heading', { level: 1, name: 'Why small tools outlive big platforms' }).waitFor()
    check(`${scheme}: article is in focus mode: no header or tab bar, just a back link`, (await page.getByRole('link', { name: 'Back to library' }).count()) === 1 && (await page.locator('[data-slot="app-shell-header"]').count()) === 0 && (await tabBar(page).count()) === 0)
    check(`${scheme}: article has a favourite toggle and an original link`, (await page.getByRole('button', { name: /favorites/ }).count()) === 1 && (await page.getByRole('link', { name: 'Open original' }).count()) === 1)
    check(`${scheme}: article has a reading settings button`, (await page.getByRole('button', { name: 'Reading settings' }).count()) === 1)
    // The reading theme is independent of the app theme, now on the app root.
    const readingBody = page.locator('.article-prose')
    check(`${scheme}: reading theme defaults to light on the app root`, (await readingThemeOf(page)) === 'light')
    check(`${scheme}: the article text is a reading card`, (await readingBody.getAttribute('data-slot')) === 'reading-card')
    const bodyColour = await page.locator('.article-prose p').first().evaluate((el) => getComputedStyle(el).color)
    const bodyBackground = await readingBody.evaluate((el) => getComputedStyle(el).backgroundColor)
    check(`${scheme}: light reading theme paints white with near-black text`, bodyBackground === 'rgb(255, 255, 255)' && bodyColour === 'rgb(26, 24, 21)', `${bodyBackground} / ${bodyColour}`)
    await shot(page, scheme, 'article')

    // The four reading themes at phone width, chosen from the article view.
    for (const theme of ['light', 'sepia', 'dark', 'night']) {
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.getByRole('button', { name: 'Reading settings' }).click()
      const panel = page.getByRole('dialog')
      await panel.waitFor()
      if (theme !== 'light') await panel.getByRole('button', { name: theme === 'sepia' ? 'Sepia' : theme === 'dark' ? 'Dark' : 'Night', exact: true }).click()
      check(`${scheme}: reading theme ${theme} applies to the whole app`, (await readingThemeOf(page)) === theme && (await page.evaluate(() => localStorage.getItem('ds-reading-theme'))) === theme)
      await panel.getByRole('button', { name: 'Close' }).click()
      await panel.waitFor({ state: 'detached' })
      await page.evaluate(() => window.scrollTo(0, 0))
      check(`${scheme}: ${theme} reading view: no horizontal overflow`, (await overflow(page)) <= 0, `${await overflow(page)}px`)
      await page.screenshot({ path: path.join(outDir, `${scheme}-article-reading-${theme}.png`) })
    }

    // The reading theme choice persists across a reload.
    await page.reload()
    await page.getByRole('heading', { level: 1 }).waitFor()
    check(`${scheme}: night reading theme survives a reload`, (await readingThemeOf(page)) === 'night')
    await page.evaluate(() => { localStorage.removeItem('reader-reading-view'); localStorage.removeItem('ds-reading-theme') })

    const star = page.getByRole('button', { name: /favorites/ })
    const before = await star.getAttribute('aria-pressed')
    await star.click()
    check(`${scheme}: favourite toggles`, (await star.getAttribute('aria-pressed')) !== before)
    await page.getByRole('link', { name: 'Back to library' }).click()
    await page.getByRole('heading', { level: 1, name: 'Library' }).waitFor()
    check(`${scheme}: back returns to the library`, true)
    await context.close()
  }

  // Settings: Appearance, Labels, Account.
  {
    const { context, page } = await openPage('ok', '/settings', { scheme })
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor()
    await page.getByRole('heading', { level: 2, name: 'Labels' }).waitFor()
    await page.getByText('Design', { exact: true }).waitFor()
    check(`${scheme}: settings has Appearance, Labels, Share sheet and Account`, (await page.getByRole('heading', { level: 2 }).allTextContents()).join(',') === 'Appearance,Labels,Share sheet,Account')
    check(`${scheme}: Settings has a back link to the library and no tab bar`, (await page.getByRole('link', { name: 'Back to library' }).count()) === 1 && (await tabBar(page).count()) === 0)
    await shot(page, scheme, 'settings')
    await page.getByRole('heading', { level: 2, name: 'Account' }).scrollIntoViewIfNeeded()
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await shot(page, scheme, 'settings-labels-account')
    await page.evaluate(() => window.scrollTo(0, 0))

    // Add and remove a label.
    await page.getByLabel('Label name').fill('Weekend')
    await page.getByRole('button', { name: 'Colour #ec4899' }).click()
    await page.getByRole('button', { name: 'Add' }).click()
    await page.getByText('Weekend', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Remove label Weekend' }).click()
    await page.getByText('Weekend', { exact: true }).waitFor({ state: 'detached' })
    check(`${scheme}: label added and removed`, true)

    // Theme choice persists across a reload.
    await page.getByRole('button', { name: 'Dark', exact: true }).click()
    check(`${scheme}: choosing Dark applies it`, await isDark(page))
    await page.reload()
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor()
    check(`${scheme}: Dark survives a reload`, await isDark(page))
    await page.getByRole('button', { name: 'Light', exact: true }).click()
    check(`${scheme}: choosing Light applies it`, !(await isDark(page)))
    await context.close()
  }

  // Sign-in: passkey and email link.
  {
    const { context, page } = await openPage('signedout', '/', { scheme })
    await page.getByRole('heading', { level: 1, name: 'Sign in to Read' }).waitFor()
    check(`${scheme}: sign-in offers a passkey and an email link`, (await page.getByRole('button', { name: 'Sign in with a passkey' }).count()) === 1 && (await page.getByRole('button', { name: 'Email me a sign-in link' }).count()) === 1)
    await shot(page, scheme, 'signin')
    await page.getByLabel('Email').fill('owner@example.com')
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await page.getByText(/Check your email/).waitFor()
    check(`${scheme}: email link confirmation`, true)
    await shot(page, scheme, 'signin-link-sent')
    await context.close()
  }

  // Empty library.
  {
    const { context, page } = await openPage('empty', '/', { scheme })
    await page.getByText('Nothing to read').waitFor()
    check(`${scheme}: empty library offers to save the first article`, (await page.getByRole('button', { name: 'Save your first article' }).count()) === 1)
    await shot(page, scheme, 'empty')
    await context.close()
  }

  // Loading skeleton.
  {
    const { context, page } = await openPage('slow', '/', { scheme })
    await page.getByRole('status', { name: 'Loading articles' }).waitFor()
    check(`${scheme}: loading shows skeleton cards`, (await page.locator('[data-slot="skeleton"]').count()) > 0)
    await shot(page, scheme, 'loading')
    await context.close()
  }

  // Offline notice.
  {
    const { context, page } = await openPage('ok', '/', { scheme })
    await page.locator('[data-slot="card-list-item"]').first().waitFor()
    await context.setOffline(true)
    await page.getByRole('status').filter({ hasText: 'Offline' }).waitFor()
    check(`${scheme}: offline notice inside the page`, true)
    await shot(page, scheme, 'offline')
    await context.close()
  }
}

// The four reading themes on the library and an article at 390px, stored before first paint:
// the Playwright evidence for issue.
for (const theme of ['light', 'sepia', 'dark', 'night']) {
  {
    const { context, page } = await openPage('ok', '/', { readingTheme: theme })
    await page.locator('[data-slot="card-list-item"]').first().waitFor()
    const background = await page.locator('[data-slot="app-shell"]').evaluate((el) => getComputedStyle(el).backgroundColor)
    check(`reading ${theme} library: root carries the theme before paint and paints its palette`, (await readingThemeOf(page)) === theme && background === READING_BACKGROUNDS[theme], `${await readingThemeOf(page)} / ${background}`)
    check(`reading ${theme} library: no horizontal overflow`, (await overflow(page)) <= 0, `${await overflow(page)}px`)
    await page.screenshot({ path: path.join(outDir, `reading-${theme}-library.png`) })
    await context.close()
  }
  {
    const { context, page } = await openPage('ok', '/article/a1', { readingTheme: theme })
    await page.locator('.article-prose').waitFor()
    const background = await page.locator('[data-slot="app-shell"]').evaluate((el) => getComputedStyle(el).backgroundColor)
    const card = await page.locator('.article-prose').evaluate((el) => getComputedStyle(el).backgroundColor)
    check(`reading ${theme} article: root and reading card carry the theme palette`, (await readingThemeOf(page)) === theme && background === READING_BACKGROUNDS[theme] && card === READING_BACKGROUNDS[theme], `${await readingThemeOf(page)} / ${background} / ${card}`)
    check(`reading ${theme} article: no horizontal overflow`, (await overflow(page)) <= 0, `${await overflow(page)}px`)
    await page.screenshot({ path: path.join(outDir, `reading-${theme}-article.png`) })
    await context.close()
  }
}

// App switcher and the other themes on the settings page.
{
  const { context, page } = await openPage('ok', '/', { scheme: 'light' })
  await page.locator('[data-slot="card-list-item"]').first().waitFor()
  await page.getByRole('button', { name: 'Library', exact: true }).click()
  const sheet = page.getByRole('dialog')
  await sheet.waitFor()
  check('switcher lists the other apps', (await sheet.getByRole('link').allTextContents()).length === 10)
  check('switcher marks Read as current', (await sheet.getByRole('link', { name: 'Read', exact: true }).getAttribute('aria-current')) === 'true')
  check('switcher shows names only, with no app descriptions', (await sheet.getByText('Read-later & article library').count()) === 0)
  await page.screenshot({ path: path.join(outDir, 'light-app-switcher.png') })
  await context.close()
}

await browser.close()
if (failures.length > 0) {
  console.error(`${failures.length} browser check(s) failed`)
  process.exit(1)
}
console.log('all browser checks passed')
