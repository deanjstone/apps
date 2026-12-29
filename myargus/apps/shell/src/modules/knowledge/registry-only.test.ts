import { describe, expect, it } from 'vitest'

// Guard for frontend adoption, kept for the knowledge module: its code composes the registry
// primitives in src/components/ui and imports no component library itself. Ported from privaterepo
// notice-board-web's registry-only test; the vendored primitives are the shell's, not this module's.

const MODULE_SOURCES = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

// Native <select>, radio and range inputs stay: the registry has no radio group, and its Select
// and Slider are custom widgets rather than drop-ins for the form controls.
const HAND_ROLLED_CONTROL = /<(?:button|textarea|dialog)[\s>]|<input(?=[\s>])(?![^>]*\btype="(?:radio|range)")/
const COMPONENT_LIBRARY_IMPORT = /from ['"](@base-ui\/react|@radix-ui\/|@headlessui\/|@mui\/|antd|react-aria|@shadcn\/react)/

describe('registry-only UI in the knowledge module', () => {
  it('finds the module sources', () => {
    expect(Object.keys(MODULE_SOURCES).length).toBeGreaterThan(5)
  })

  it('renders no hand-rolled buttons, inputs, textareas or dialogs', () => {
    expect(Object.entries(MODULE_SOURCES).filter(([, source]) => HAND_ROLLED_CONTROL.test(source)).map(([file]) => file)).toEqual([])
  })

  it('imports no component library except through the registry primitives', () => {
    expect(Object.entries(MODULE_SOURCES).filter(([, source]) => COMPONENT_LIBRARY_IMPORT.test(source)).map(([file]) => file)).toEqual([])
  })
})
