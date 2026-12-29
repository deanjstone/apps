import { describe, expect, it } from 'vitest'

// Guard for frontend adoption: stockade is built from deanjstone/frontend
// registry components. Every vendored primitive is a registry item installed by the shadcn CLI
// at the tag pinned in components.json, and app code composes those primitives rather than
// importing a component library itself. Ported from privaterepo notice-board-web's registry-only test.

// registry.json item names at the pinned tag (v3.1.0, components.json).
const REGISTRY_ITEMS = new Set([
  'theme', 'theme-preference', 'nav-link', 'use-theme-preference', 'page-header', 'empty-page', 'app-switcher',
  'app-shell', 'settings-page', 'login', 'utils', 'button', 'card', 'card-list', 'label', 'input', 'dialog', 'tabs', 'table',
  'badge', 'alert-dialog', 'avatar', 'checkbox', 'collapsible', 'drawer', 'dropdown-menu', 'popover', 'progress',
  'scroll-area', 'select', 'separator', 'sheet', 'skeleton', 'slider', 'sonner', 'switch', 'textarea', 'message',
  'bubble', 'marker', 'attachment', 'message-scroller', 'tooltip', 'use-mobile', 'item', 'empty', 'sidebar',
  'spinner', 'field', 'input-group', 'toggle', 'toggle-group', 'button-group', 'link-pill-core', 'link-pill-css',
  'link-pill-html', 'link-pill', 'breadcrumb', 'command', 'trace', 'code-block', 'use-highlighted-code',
  'highlighter', 'questionnaire', 'design-check', 'focus-back',
])

// Registry blocks are vendored at src/components/<name>.tsx, not only under ui.
const VENDORED_BLOCKS = new Set([
  'app-shell', 'app-switcher', 'empty-page', 'focus-back', 'login', 'page-header', 'settings-page',
])

const VENDORED_RAW = import.meta.glob<string>(
  ['../components/ui/**/*.{ts,tsx}', '../components/*.tsx', '../lib/utils.ts'],
  { query: '?raw', import: 'default', eager: true },
)
const APP_SOURCES = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../components/ui/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const isVendoredBlock = (file: string) => {
  const match = /^\.\.\/components\/([^/]+)\.tsx$/.exec(file)
  return match !== null && VENDORED_BLOCKS.has(match[1] ?? '')
}
const VENDORED = Object.fromEntries(
  Object.entries(VENDORED_RAW).filter(([file]) => file.includes('/components/ui/') || file.endsWith('/lib/utils.ts') || isVendoredBlock(file)),
)
const APP_CODE = Object.fromEntries(Object.entries(APP_SOURCES).filter(([file]) => !isVendoredBlock(file)))

const itemName = (file: string) => file.replace(/^.*\//, '').replace(/\.tsx?$/, '')
// Native <select>, radio and range inputs stay: the registry has no radio group, and its Select
// and Slider are custom widgets rather than drop-ins for the form controls.
const HAND_ROLLED_CONTROL = /<(?:button|textarea|dialog)[\s>]|<input(?=[\s>])(?![^>]*\btype="(?:radio|range)")/
const COMPONENT_LIBRARY_IMPORT = /from ['"](@base-ui\/react|@radix-ui\/|@headlessui\/|@mui\/|antd|react-aria|@shadcn\/react)/

describe('registry-only UI', () => {
  it('every vendored ui primitive is a frontend registry item', () => {
    expect(Object.keys(VENDORED).length).toBeGreaterThan(5)
    expect(Object.keys(VENDORED).map(itemName).filter((name) => !REGISTRY_ITEMS.has(name))).toEqual([])
  })

  it('vendored primitives import Base UI, never Radix', () => {
    expect(Object.entries(VENDORED).filter(([, source]) => /@radix-ui\//.test(source)).map(([file]) => file)).toEqual([])
  })

  it('app code renders no hand-rolled buttons, inputs, textareas or dialogs', () => {
    expect(Object.entries(APP_CODE).filter(([, source]) => HAND_ROLLED_CONTROL.test(source)).map(([file]) => file)).toEqual([])
  })

  it('app code imports no component library except through the registry primitives', () => {
    expect(Object.entries(APP_CODE).filter(([, source]) => COMPONENT_LIBRARY_IMPORT.test(source)).map(([file]) => file)).toEqual([])
  })
})
