import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'
import { webcrypto } from 'node:crypto'
import { afterEach } from 'vitest'
import { cleanup, configure } from '@testing-library/react'

// jsdom ships `crypto.getRandomValues` but not `crypto.subtle`, and the share-sheet
// token digest uses Web Crypto exactly as the browser does.
if (typeof globalThis.crypto?.subtle === 'undefined') {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
}

// The @ui-sdk sheets, dialogs and popovers render in the browser's top layer and read
// animations, scrollIntoView, ResizeObserver and CSS.supports, none of which jsdom has.
// These stubs come from frontend's test/setup/ui-sdk.ts; the real browser
// checks cover the native popup behaviour.
if (typeof HTMLElement !== 'undefined') {
  HTMLElement.prototype.showPopover ??= function () {}
  HTMLElement.prototype.hidePopover ??= function () {}
  Element.prototype.getAnimations ??= () => []
  Element.prototype.scrollIntoView ??= function () {}
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  if (typeof CSS === 'undefined') {
    Object.defineProperty(globalThis, 'CSS', { value: { supports: () => false }, configurable: true })
  } else if (typeof CSS.supports !== 'function') {
    Object.defineProperty(CSS, 'supports', { value: () => false, configurable: true })
  }
  document.head.append(
    Object.assign(document.createElement('style'), { textContent: '[popover] { display: block !important }' }),
  )
}

// findBy* waits 1 s by default. A cold file's first test pays the first render and module
// warm-up, which under coverage on a busy CI host took 1.2-1.8 s. CI allows each test 30 s.
configure({ asyncUtilTimeout: 5000 })

afterEach(() => {
  cleanup()
})
