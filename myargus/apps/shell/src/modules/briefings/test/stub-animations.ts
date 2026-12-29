// jsdom has no Web Animations API; the briefings accordion panel waits on `getAnimations()` after
// it opens. Import this for its side effect in a test that opens a section. It is not in the
// shell's global test setup: a global stub changes how card-list drops a removed row, and the
// passkeys settings test then sees the old row beside the new one.
if (typeof Element !== 'undefined' && !('getAnimations' in Element.prototype)) {
  Object.defineProperty(Element.prototype, 'getAnimations', { value: () => [], configurable: true })
}
