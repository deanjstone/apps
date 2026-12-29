// Browser check for the stockade harness. Run with the harness server up
// (`pnpm --filter @myargus/stockade harness`):
//   node apps/stockade/harness/check.mjs [screenshot-dir]
// Supabase is never contacted: lib/supabase.ts is swapped for a fixture fake, and any request
// to a supabase.co origin fails the run. Screenshots are 390x844 phone captures of every
// section in light and dark (Ocean, the default theme), with fixture inventory only.
import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

// Registry URLs for the checks below: the bash twin of links.ts, so the harness never types a host.
const linkUrl = (...args) => execFileSync('bash', [new URL('../../../scripts/links.sh', import.meta.url).pathname, ...args], { encoding: 'utf8' }).trim()

const BASE = process.env.HARNESS_URL ?? 'http://localhost:5176'
const outDir = process.argv[2] ?? 'harness-screenshots'
mkdirSync(outDir, { recursive: true })

const PHONE = { width: 390, height: 844 }
const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

const browser = await chromium.launch()
const shot = (page, name) => page.screenshot({ path: path.join(outDir, `${name}.png`) })

async function open(scenario, hash, { colorScheme = 'light', viewport = PHONE } = {}) {
  const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.supabaseCalls = 0
  page.errors = []
  page.on('pageerror', (error) => page.errors.push(error.message))
  await page.route(/supabase\.co/, (route) => {
    page.supabaseCalls++
    return route.abort()
  })
  await page.goto(`${BASE}/?scenario=${scenario}${hash}`)
  return { context, page }
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
const tabBar = (page) => page.locator('[data-slot="app-shell-tabbar"]')
const h1 = (page) => page.getByRole('heading', { level: 1 })

const SECTIONS = [
  ['items', '#items', 'Items'],
  ['products', '#products', 'Products'],
  ['lowstock', '#lowstock', 'Low Stock'],
  ['shopping', '#shopping', /Shopping List/],
  ['locations', '#locations', 'Locations'],
  ['categories', '#categories', 'Categories'],
  ['settings', '#settings', 'Settings'],
]

// 1. Every section on a phone, light and dark: one h1, no horizontal overflow, the tab bar.
for (const colorScheme of ['light', 'dark']) {
  for (const [id, hash, title] of SECTIONS) {
    const { context, page } = await open('ok', hash, { colorScheme })
    await h1(page).waitFor()
    await page.waitForTimeout(250)
    const heading = await h1(page).allTextContents()
    check(`${colorScheme}/${id}: one h1`, heading.length === 1 && (typeof title === 'string' ? heading[0] === title : title.test(heading[0])), heading.join('|'))
    check(`${colorScheme}/${id}: no horizontal overflow`, (await overflow(page)) <= 0, String(await overflow(page)))
    check(`${colorScheme}/${id}: follows the system ${colorScheme} mode`, (await page.evaluate(() => document.documentElement.classList.contains('dark'))) === (colorScheme === 'dark'))
    check(`${colorScheme}/${id}: Ocean is the default theme`, (await page.evaluate(() => document.documentElement.dataset.theme)) === 'ocean')
    check(`${colorScheme}/${id}: four tabs and More`, (await tabBar(page).getByRole('link').count()) === 4 && (await tabBar(page).getByRole('button', { name: 'More' }).count()) === 1)
    check(`${colorScheme}/${id}: no page errors`, page.errors.length === 0, page.errors.join('; '))
    check(`${colorScheme}/${id}: no Supabase network calls`, page.supabaseCalls === 0)
    await shot(page, `${colorScheme}-${id}`)
    await context.close()
  }
}

// 2. Sign-in page, light and dark.
for (const colorScheme of ['light', 'dark']) {
  const { context, page } = await open('signed-out', '#items', { colorScheme })
  await page.getByRole('heading', { name: 'Sign in to Stockade' }).waitFor()
  check(`${colorScheme}/login: passkey button and password form`, (await page.getByRole('button', { name: 'Sign in with a passkey' }).count()) === 1 && (await page.getByLabel('Password').count()) === 1)
  check(`${colorScheme}/login: link out to myargus passkeys`, (await page.getByRole('link', { name: 'myargus settings' }).getAttribute('href')) === `${linkUrl('url', 'shell')}settings/passkeys`)
  check(`${colorScheme}/login: no horizontal overflow`, (await overflow(page)) <= 0)
  await shot(page, `${colorScheme}-login`)
  await context.close()
}

// 3. Empty states (the emoji blocks) on a phone.
for (const colorScheme of ['light', 'dark']) {
  for (const [id, hash, text] of [['lowstock', '#lowstock', 'No low-stock products'], ['shopping', '#shopping', 'Your shopping list is empty']]) {
    const { context, page } = await open('empty', hash, { colorScheme })
    await page.getByText(text).waitFor()
    check(`${colorScheme}/empty-${id}: empty page shown`, true)
    check(`${colorScheme}/empty-${id}: no horizontal overflow`, (await overflow(page)) <= 0)
    await shot(page, `${colorScheme}-empty-${id}`)
    await context.close()
  }
}

// 4. Hash navigation: tabs, active state, back/forward, More sheet.
{
  const { context, page } = await open('ok', '#items')
  await h1(page).waitFor()
  await tabBar(page).getByRole('link', { name: 'Low Stock' }).click()
  await page.getByRole('heading', { name: 'Low Stock', level: 1 }).waitFor()
  check('nav: a tab changes the hash and the page', page.url().endsWith('#lowstock'))
  check('nav: only the current tab is aria-current', (await tabBar(page).locator('[aria-current="page"]').allTextContents()).join() === 'Low Stock')
  await page.goBack()
  await page.getByRole('heading', { name: 'Items', level: 1 }).waitFor()
  check('nav: browser back returns to Items with its tab current', (await tabBar(page).locator('[aria-current="page"]').allTextContents()).join() === 'Items')

  await tabBar(page).getByRole('button', { name: 'More' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.waitFor()
  check('nav: More lists Locations, Categories and Settings', (await sheet.getByRole('link').allTextContents()).join() === 'Locations,Categories,Settings')
  await page.waitForTimeout(600)
  await shot(page, 'light-more')
  await sheet.getByRole('link', { name: 'Categories' }).click()
  await page.getByRole('heading', { name: 'Categories', level: 1 }).waitFor()
  await page.waitForTimeout(400)
  check('nav: choosing from More closes the sheet', (await page.getByRole('dialog').count()) === 0)
  check('nav: More is lit while a More page is current', (await tabBar(page).getByRole('button', { name: 'More' }).getAttribute('data-active')) === 'true')
  check('nav: no Supabase network calls', page.supabaseCalls === 0)
  await context.close()
}

// 5. Sidebar from 1024px, no tab bar.
{
  const { context, page } = await open('ok', '#products', { viewport: { width: 1280, height: 800 } })
  await h1(page).waitFor()
  check('desktop: the sidebar lists every section', (await page.locator('[data-slot="app-shell-sidebar"]').getByRole('link').count()) === 7)
  check('desktop: no tab bar', !(await tabBar(page).isVisible()))
  await shot(page, 'light-desktop-products')
  await context.close()
}

// 6. Settings: Appearance persists, passkeys link, sign out.
{
  const { context, page } = await open('ok', '#settings')
  await h1(page).waitFor()
  check('settings: link out to the shell passkeys', (await page.getByRole('link', { name: 'Manage passkeys' }).getAttribute('href')) === `${linkUrl('url', 'shell')}settings/passkeys`)
  check('settings: shows who is signed in', (await page.getByText('owner@example.com').count()) === 1)
  await page.getByRole('group', { name: 'Colour mode' }).getByRole('button', { name: 'Dark' }).click()
  check('settings: Dark applies at once', await page.evaluate(() => document.documentElement.classList.contains('dark')))
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Grove' }).click()
  check('settings: Grove applies at once', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'grove')
  await page.reload()
  await h1(page).waitFor()
  check('settings: the choice survives a reload (localStorage on localhost)', (await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.classList.contains('dark'), localStorage.getItem('ds-theme')].join())) === 'grove,true,grove.dark')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await shot(page, 'dark-settings-grove')
  await page.getByRole('button', { name: 'Sign out', exact: true }).last().click()
  await page.getByRole('heading', { name: 'Sign in to Stockade' }).waitFor()
  check('settings: Sign out returns to the sign-in page', true)
  await context.close()
}

// 7. Login flow: wrong password shows the error, then a password signs in.
{
  const { context, page } = await open('signed-out', '#items')
  await page.getByLabel('Email').fill('owner@example.com')
  await page.getByLabel('Password').fill('wrong')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByText('Invalid login credentials').waitFor()
  check('login: a rejected password shows the message', true)
  await shot(page, 'light-login-error')
  await page.getByLabel('Password').fill('right')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('heading', { name: 'Items', level: 1 }).waitFor()
  check('login: a good password lands on Items', true)
  await context.close()
}

// 8. Inventory still works: add an item through the header action, then the Products scan button.
{
  const { context, page } = await open('ok', '#items')
  await page.getByRole('button', { name: '+ Add item' }).click()
  await page.getByLabel('Name *').fill('Torch')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByText('Torch', { exact: true }).waitFor()
  check('items: adding an item shows it in the list', true)
  await page.goto(`${BASE}/#products`)
  await page.getByRole('button', { name: '+ Add product' }).click()
  await page.getByTitle('Scan barcode').click()
  const scanner = page.getByRole('dialog', { name: 'Scan a barcode' })
  await scanner.waitFor()
  await page.waitForTimeout(500)
  const box = await scanner.boundingBox()
  check('scanner: covers the whole phone screen above the tab bar', box.width === PHONE.width && box.height === PHONE.height)
  await shot(page, 'light-scanner')
  await scanner.getByRole('button').click()
  check('scanner: Close/Cancel dismisses it', (await page.getByRole('dialog', { name: 'Scan a barcode' }).count()) === 0)
  await shot(page, 'light-products-form')
  check('items/products: no horizontal overflow with the form open', (await overflow(page)) <= 0)
  await context.close()
}

await browser.close()
console.log(failures.length ? `\n${failures.length} FAILED` : '\nall checks passed')
process.exit(failures.length ? 1 : 0)
