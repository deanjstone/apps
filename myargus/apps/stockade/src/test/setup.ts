import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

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

afterEach(() => {
  cleanup()
})
