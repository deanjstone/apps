// issue (map issue, decision 5): headless WebKit render check for the per-device
// Theme (Ocean default, DS opt-in) and Font (default IBM Plex Sans, Aspekta + Azeret Mono opt-in)
// settings in every myargus app.
//
//   node scripts/theme-font-screenshots.mjs --out <dir> [--app shell,reader,...] [--keep <dir>]
//
// For each app it starts the app's own fixture harness (the dev server with Supabase swapped for a
// signed-in fake), then, ONE WebKit page at a time:
//   - opens the app's main page and, where the app has a Settings page, that page, for every
//     theme x light/dark x font at 390x844 and 320x844 (a phone), and DS dark + Aspekta at 1280x900;
//   - seeds the stored choice the way the Settings page stores it (localStorage `ds-theme` and
//     `ds-font`) before the page loads, then checks: nothing scrolls sideways; <html> already
//     carries the stored theme, mode and font when React first renders (the init scripts ran
//     before first paint); with Aspekta the Aspekta file loads and is the computed face; with the
//     default font no DS font file is ever requested and IBM Plex Sans stays;
//   - checks that a fresh device and one that stores `ocean.<mode>` render the same colours and
//     face (the default look does not change for anyone who does not opt in);
//   - on the Settings pages drives the flow at 390 and 320: every Theme and Font row is at least
//     44 px tall; picking DS then Aspekta sets both attributes and both stored keys; a reload
//     keeps them; Dark keeps both; Default font removes the attribute; Ocean restores the default.
// Exits non-zero on any failure. One app's server runs at a time and is stopped before the next.
// Supabase and every network origin other than the local harness are never contacted: requests to
// a supabase.co origin are aborted.
//
// `--keep <dir>` also copies the screenshots worth reviewing (the committed set) into <dir>.
// `--before` is for a checkout of origin/main (`--root <checkout>`, `pnpm install` done): it shoots
// only the default pages, light and dark, as before-<app>-<page>-<width>-<mode>.png, so they can be
// compared with this branch's ocean-<mode>-default shots. Settings pages are shot 1800 px tall so the
// fixed bottom navigation does not cover rows in the full-page capture.
import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { webkit } from '@playwright/test'

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}
const ROOT = resolve(arg('root', fileURLToPath(new URL('../', import.meta.url))))
const OUT = arg('out')
if (!OUT) throw new Error('pass --out <dir>')
const KEEP = arg('keep')
const BEFORE = process.argv.includes('--before')
const ONLY = arg('app')?.split(',')
mkdirSync(OUT, { recursive: true })
if (KEEP) mkdirSync(KEEP, { recursive: true })

const SETTINGS_READY = '[role="group"][aria-label="Theme"]'

const APPS = [
  {
    name: 'shell',
    servers: [{ command: ['apps/shell/node_modules/.bin/vite', '--config', 'vite.harness.config.ts'], cwd: 'apps/shell', env: { VITE_ECOSYSTEM_API_URL: 'https://ecosystem.harness.test/api' }, url: 'http://localhost:5175/' }],
    pages: [],
    settings: { url: 'http://localhost:5175/settings', wait: SETTINGS_READY },
  },
  {
    name: 'reader',
    servers: [{ command: ['apps/reader/node_modules/.bin/vite', '--config', 'vite.harness.config.ts'], cwd: 'apps/reader', url: 'http://localhost:5186/reader/' }],
    pages: [{ name: 'library', url: 'http://localhost:5186/reader/', wait: '[data-slot="card-list-item"]' }],
    settings: { url: 'http://localhost:5186/reader/settings', wait: SETTINGS_READY },
  },
  {
    name: 'knowledge',
    servers: [{ command: ['apps/shell/node_modules/.bin/vite', '--config', 'vite.harness.config.ts'], cwd: 'apps/shell', url: 'http://localhost:5175/knowledge' }],
    pages: [{ name: 'entities', url: 'http://localhost:5175/knowledge/entities', wait: '[data-slot="card-list-item"]' }],
    settings: { url: 'http://localhost:5175/knowledge/settings', wait: SETTINGS_READY },
  },
  {
    name: 'stockade',
    servers: [{ command: ['apps/stockade/node_modules/.bin/vite', '--config', 'harness/vite.config.ts'], cwd: 'apps/stockade', url: 'http://localhost:5176/' }],
    pages: [{ name: 'items', url: 'http://localhost:5176/?scenario=ok#items', wait: '[data-slot="card-list-item"]' }],
    settings: { url: 'http://localhost:5176/?scenario=ok#settings', wait: SETTINGS_READY },
  },
  {
    // Briefings is a module of the shell, so it follows the shell's Settings page and only its own
    // page is checked. Jobs is a module of the shell too, run through the shell's own harness.
    name: 'briefings',
    servers: [
      { command: ['node', 'apps/shell/harness/briefings-fake-hub.mjs', '4180'], cwd: '.', url: 'http://127.0.0.1:4180/api/briefings' },
      { command: ['apps/shell/node_modules/.bin/vite', '--config', 'vite.harness.config.ts'], cwd: 'apps/shell', env: { VITE_BRIEFINGS_API_URL: 'http://127.0.0.1:4180/api' }, url: 'http://localhost:5175/briefings' },
    ],
    pages: [{ name: 'briefing', url: 'http://localhost:5175/briefings', wait: 'text=Do today' }],
  },
  {
    name: 'jobs',
    servers: [
      { command: ['node', 'apps/shell/harness/jobs-fake-api.mjs', '4192'], cwd: '.', url: 'http://127.0.0.1:4192/jobs/roles' },
      { command: ['apps/shell/node_modules/.bin/vite', '--config', 'vite.harness.config.ts'], cwd: 'apps/shell', env: { VITE_JOBS_API_ORIGIN: 'http://127.0.0.1:4192' }, url: 'http://localhost:5175/jobs' },
    ],
    pages: [{ name: 'roles', url: 'http://localhost:5175/jobs', wait: 'text=Open roles' }],
  },
]

const PHONES = [
  ['390', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
  ['320', { viewport: { width: 320, height: 844 }, isMobile: true, hasTouch: true }],
]
const DESKTOP = ['1280', { viewport: { width: 1280, height: 900 } }]
const COMBINATIONS = ['ocean', 'ds'].flatMap((theme) => ['light', 'dark'].flatMap((mode) => ['default', 'aspekta'].map((font) => ({ theme, mode, font }))))
// The shots committed for review; every combination is still checked.
const KEPT = new Set(['ocean-light-default', 'ds-light-default', 'ds-dark-default', 'ds-light-aspekta', 'ds-dark-aspekta', 'ocean-dark-aspekta'])

// Records <html>'s theme, mode and font the moment React first puts something in #root (#app in Stockade): the init
// scripts in <head> must already have set them.
const FIRST_RENDER = `(() => {
  const observer = new MutationObserver(() => {
    const root = document.getElementById('root') || document.getElementById('app')
    if (!root || !root.firstChild || window.__firstRender) return
    const html = document.documentElement
    window.__firstRender = { theme: html.getAttribute('data-theme'), font: html.getAttribute('data-font'), dark: html.classList.contains('dark') }
    observer.disconnect()
  })
  observer.observe(document, { childList: true, subtree: true })
})()`

const seed = ({ theme, mode, font }) =>
  `try { localStorage.setItem('ds-theme', ${JSON.stringify(`${theme}.${mode}`)}); ${
    font === 'aspekta' ? "localStorage.setItem('ds-font', 'aspekta')" : "localStorage.removeItem('ds-font')"
  } } catch (error) {}`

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
const report = (ok, label, detail = '') => {
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` ${detail}` : ''}`)
}

const browser = await webkit.launch()

// One context, one page; closed by the caller. `choice` seeds the stored preference; null is a fresh device.
async function openPage(options, choice, spec, colorScheme) {
  const context = await browser.newContext({ ...options, deviceScaleFactor: 1, colorScheme: colorScheme ?? 'light' })
  await context.addInitScript(FIRST_RENDER)
  if (choice) await context.addInitScript(seed(choice))
  const page = await context.newPage()
  const fontRequests = []
  page.on('request', (request) => {
    if (request.url().includes('/fonts/ds/')) fontRequests.push(request.url())
  })
  await page.route(/supabase\.co/, (route) => route.abort())
  if (spec.route) await spec.route(page)
  await page.goto(spec.url)
  await page.locator(spec.wait).first().waitFor({ timeout: 20_000 })
  // A font declared by @font-face loads on first use; wait for that load, not just for the ready promise.
  if (choice?.font === 'aspekta') await page.evaluate(() => document.fonts.load('16px "Aspekta Variable"'))
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  return { context, page, fontRequests }
}

const readLook = (page) =>
  page.evaluate(() => {
    const html = document.documentElement
    const body = getComputedStyle(document.body)
    const faces = [...document.fonts].filter((face) => face.status === 'loaded').map((face) => face.family.replaceAll('"', ''))
    return {
      theme: html.getAttribute('data-theme'),
      dark: html.classList.contains('dark'),
      font: html.getAttribute('data-font'),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      background: body.backgroundColor,
      color: body.color,
      family: body.fontFamily,
      faces,
      firstRender: window.__firstRender ?? null,
    }
  })

const sized = (options, spec) => (spec.height ? { ...options, viewport: { ...options.viewport, height: spec.height } } : options)

async function checkCombination(app, page, spec, viewportName, combination, shot) {
  const { context, page: tab, fontRequests } = await openPage(sized(shot.options, spec), combination, spec, combination.mode)
  try {
    const look = await readLook(tab)
    const wantFont = combination.font === 'aspekta' ? 'aspekta' : null
    const first = look.firstRender
    const problems = []
    if (look.overflow > 0) problems.push(`overflow=${look.overflow}`)
    if (look.theme !== combination.theme || look.dark !== (combination.mode === 'dark') || look.font !== wantFont) problems.push(`html=${look.theme}/${look.dark ? 'dark' : 'light'}/${look.font}`)
    if (!first || first.theme !== combination.theme || first.dark !== (combination.mode === 'dark') || first.font !== wantFont) problems.push(`first render=${JSON.stringify(first)}`)
    if (wantFont) {
      if (!look.family.replaceAll('"', '').startsWith('Aspekta Variable')) problems.push(`face=${look.family}`)
      if (!look.faces.includes('Aspekta Variable')) problems.push('Aspekta file not loaded')
    } else {
      if (fontRequests.length > 0) problems.push(`requested ${fontRequests.length} DS font file(s)`)
      if (!look.family.includes('IBM Plex Sans')) problems.push(`face=${look.family}`)
    }
    report(problems.length === 0, `${app.name.padEnd(9)} ${spec.name.padEnd(9)} ${viewportName.padEnd(5)} ${combination.theme}-${combination.mode}-${combination.font}`, problems.join(' '))
    const file = `${app.name}-${spec.name}-${viewportName}-${combination.theme}-${combination.mode}-${combination.font}.png`
    await tab.screenshot({ path: join(OUT, file), fullPage: spec.fullPage ?? false })
    if (KEEP && (viewportName === '1280' || (viewportName === '390' ? KEPT.has(`${combination.theme}-${combination.mode}-${combination.font}`) : `${combination.theme}-${combination.mode}-${combination.font}` === 'ds-dark-aspekta'))) {
      copyFileSync(join(OUT, file), join(KEEP, file))
    }
  } finally {
    await context.close()
  }
}

// A device that never opts in: no stored choice looks like the stored default (Ocean, default font).
async function checkDefaultUnchanged(app, spec) {
  for (const mode of ['light', 'dark']) {
    const fresh = await openPage(sized(PHONES[0][1], spec), null, spec, mode)
    let freshLook
    try {
      freshLook = await readLook(fresh.page)
      freshLook.requests = fresh.fontRequests.length
    } finally {
      await fresh.context.close()
    }
    const stored = await openPage(sized(PHONES[0][1], spec), { theme: 'ocean', mode, font: 'default' }, spec, mode)
    let storedLook
    try {
      storedLook = await readLook(stored.page)
    } finally {
      await stored.context.close()
    }
    const same = freshLook.background === storedLook.background && freshLook.color === storedLook.color && freshLook.family === storedLook.family
    const plain = freshLook.theme === 'ocean' && freshLook.font === null && freshLook.requests === 0 && freshLook.family.includes('IBM Plex Sans')
    report(same && plain, `${app.name.padEnd(9)} ${spec.name.padEnd(9)} default look = stored Ocean/default (${mode})`, same && plain ? '' : JSON.stringify({ freshLook, storedLook }))
  }
}

async function checkSettingsFlow(app, viewportName, options) {
  const spec = { height: 1800, ...app.settings }
  const label = `${app.name.padEnd(9)} settings  ${viewportName.padEnd(5)} flow`
  const { context, page } = await openPage(sized(options, spec), null, spec, 'light')
  try {
    const heights = await page.evaluate(() =>
      ['Theme', 'Font'].flatMap((name) => [...document.querySelectorAll(`[role="group"][aria-label="${name}"] button`)].map((button) => Math.round(button.getBoundingClientRect().height))),
    )
    report(heights.length === 9 && heights.every((height) => height >= 44), `${label} rows`, `${heights.length} rows, heights ${heights.join(',')}`)

    const group = (name) => page.locator(`[role="group"][aria-label="${name}"]`)
    const html = () =>
      page.evaluate(() => ({
        theme: document.documentElement.getAttribute('data-theme'),
        font: document.documentElement.getAttribute('data-font'),
        dark: document.documentElement.classList.contains('dark'),
        storedTheme: localStorage.getItem('ds-theme'),
        storedFont: localStorage.getItem('ds-font'),
        cookie: document.cookie,
      }))

    await group('Theme').getByRole('button', { name: 'DS', exact: true }).click()
    await group('Font').getByRole('button', { name: 'Aspekta + Azeret Mono' }).click()
    await page.waitForTimeout(300)
    let state = await html()
    report(state.theme === 'ds' && state.font === 'aspekta' && state.storedTheme === 'ds.system' && state.storedFont === 'aspekta' && state.cookie.includes('ds-font=aspekta'), `${label} pick DS + Aspekta`, JSON.stringify(state))

    await page.reload()
    await page.locator(spec.wait).first().waitFor({ timeout: 20_000 })
    state = await html()
    report(state.theme === 'ds' && state.font === 'aspekta', `${label} reload keeps both`, JSON.stringify(state))

    await group('Colour mode').getByRole('button', { name: 'Dark', exact: true }).click()
    state = await html()
    report(state.theme === 'ds' && state.font === 'aspekta' && state.dark && state.storedTheme === 'ds.dark', `${label} Dark keeps both`, JSON.stringify(state))
    await page.screenshot({ path: join(OUT, `${app.name}-settings-flow-${viewportName}-ds-aspekta.png`), fullPage: true })
    if (KEEP) copyFileSync(join(OUT, `${app.name}-settings-flow-${viewportName}-ds-aspekta.png`), join(KEEP, `${app.name}-settings-flow-${viewportName}-ds-aspekta.png`))

    await group('Font').getByRole('button', { name: 'Default', exact: true }).click()
    state = await html()
    report(state.font === null && state.theme === 'ds', `${label} Default font removes the attribute`, JSON.stringify(state))

    await group('Theme').getByRole('button', { name: 'Ocean', exact: true }).click()
    state = await html()
    report(state.theme === 'ocean' && state.font === null, `${label} Ocean restores the default`, JSON.stringify(state))
  } finally {
    await context.close()
  }
}

try {
  for (const app of APPS) {
    if (ONLY && !ONLY.includes(app.name)) continue
    const running = []
    try {
      for (const server of app.servers) running.push(await startServer(server))
      const specs = [...app.pages, ...(app.settings ? [{ name: 'settings', fullPage: true, height: 1800, ...app.settings }] : [])]
      if (BEFORE) {
        for (const spec of specs) {
          for (const [viewportName, options] of PHONES) {
            for (const mode of ['light', 'dark']) {
              const { context, page } = await openPage(sized(options, spec), null, spec, mode)
              try {
                const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
                report(overflow <= 0, `before ${app.name.padEnd(9)} ${spec.name.padEnd(9)} ${viewportName.padEnd(5)} ${mode}`, `overflow=${overflow}`)
                await page.screenshot({ path: join(OUT, `before-${app.name}-${spec.name}-${viewportName}-${mode}.png`), fullPage: spec.fullPage ?? false })
              } finally {
                await context.close()
              }
            }
          }
        }
        continue
      }
      for (const spec of specs) {
        for (const [viewportName, options] of PHONES) {
          for (const combination of COMBINATIONS) {
            try {
              await checkCombination(app, null, spec, viewportName, combination, { options })
            } catch (error) {
              report(false, `${app.name} ${spec.name} ${viewportName} ${combination.theme}-${combination.mode}-${combination.font}`, error.message.split('\n')[0])
            }
          }
        }
        try {
          await checkCombination(app, null, spec, DESKTOP[0], { theme: 'ds', mode: 'dark', font: 'aspekta' }, { options: DESKTOP[1] })
          await checkDefaultUnchanged(app, spec)
        } catch (error) {
          report(false, `${app.name} ${spec.name} desktop/default`, error.message.split('\n')[0])
        }
      }
      if (app.settings) {
        for (const [viewportName, options] of PHONES) {
          try {
            await checkSettingsFlow(app, viewportName, options)
          } catch (error) {
            report(false, `${app.name} settings ${viewportName} flow`, error.message.split('\n')[0])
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
console.log(failures === 0 ? 'theme-font screenshots: pass' : `theme-font screenshots: ${failures} failing`)
process.exit(failures === 0 ? 0 : 1)
