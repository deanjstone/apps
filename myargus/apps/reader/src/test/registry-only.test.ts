import { describe, expect, it } from 'vitest'

// Guard for frontend adoption: reader is built from deanjstone/frontend
// registry components. Every vendored primitive is a registry item installed by the shadcn CLI
// at the tag pinned in components.json, and app code composes those primitives rather than
// importing a component library itself. Ported from privaterepo notice-board-web's registry-only test.

// registry.json item names at the pinned tag (v3.1.0, components.json).
const REGISTRY_ITEMS = new Set([
  'alert-dialog', 'app-shell', 'app-switcher', 'attachment', 'avatar', 'badge', 'breadcrumb', 'bubble',
  'button-group', 'button', 'card-list', 'card', 'checkbox', 'code-block', 'collapsible', 'command', 'design-check', 'dialog',
  'drawer', 'dropdown-menu', 'empty-page', 'empty', 'field', 'highlighter', 'input-group', 'input', 'item', 'label',
  'link-pill-core', 'link-pill-css', 'link-pill-html', 'link-pill', 'login', 'marker', 'message-scroller', 'message',
  'nav-link', 'page-header', 'popover', 'progress', 'questionnaire', 'scroll-area', 'select', 'separator',
  'settings-page', 'sheet', 'sidebar', 'skeleton', 'slider', 'sonner', 'spinner', 'switch', 'table', 'tabs',
  'textarea', 'theme-preference', 'theme-reading', 'reading-card', 'reading-theme-preference',
  'use-reading-theme-preference', 'swipe-actions', 'filter-row', 'focus-back', 'theme', 'toggle-group',
  'toggle', 'tooltip', 'trace', 'use-highlighted-code', 'use-mobile', 'use-theme-preference', 'utils'
])

// Registry blocks are vendored at src/components/<name>.tsx, not only under ui.
const VENDORED_BLOCKS = new Set([
  'app-shell', 'app-switcher', 'card-list', 'empty-page', 'filter-row', 'focus-back', 'login',
  'page-header', 'settings-page', 'swipe-actions',
])

const VENDORED_RAW = import.meta.glob<string>(
  ['../components/ui/**/*.{ts,tsx}', '../components/*.tsx'],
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
  Object.entries(VENDORED_RAW).filter(([file]) => file.includes('/components/ui/') || isVendoredBlock(file)),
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
