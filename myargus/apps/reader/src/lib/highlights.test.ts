import { describe, expect, it } from 'vitest'
import { applyHighlightsToHtml, getSelectionAnchor, resolveHighlightRange, type HighlightSpan } from './highlights'

function highlight(overrides: Partial<HighlightSpan> & Pick<HighlightSpan, 'id' | 'text'>): HighlightSpan {
  return {
    position_start: null,
    position_end: null,
    note: null,
    ...overrides,
  }
}

describe('getSelectionAnchor', () => {
  it('computes offsets relative to the article container across inline elements', () => {
    const container = document.createElement('div')
    container.innerHTML = '<p>Hello <strong>brave new</strong> world</p>'
    document.body.appendChild(container)

    const p = container.querySelector('p')!
    const strongText = container.querySelector('strong')!.firstChild!
    const range = document.createRange()
    range.setStart(p.firstChild!, 6) // "brave"
    range.setEnd(strongText, 5)

    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    expect(getSelectionAnchor(container, selection)).toEqual({
      text: 'brave',
      positionStart: 6,
      positionEnd: 11,
    })

    container.remove()
  })

  it('trims surrounding whitespace and adjusts offsets accordingly', () => {
    const container = document.createElement('div')
    container.innerHTML = '<p>Alpha   beta   gamma</p>'
    document.body.appendChild(container)

    const textNode = container.querySelector('p')!.firstChild!
    const range = document.createRange()
    range.setStart(textNode, 5) // "   beta   "
    range.setEnd(textNode, 15)

    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    expect(getSelectionAnchor(container, selection)).toEqual({
      text: 'beta',
      positionStart: 8,
      positionEnd: 12,
    })

    container.remove()
  })

  it('returns null when the selection is collapsed or outside the container', () => {
    const container = document.createElement('div')
    container.innerHTML = '<p>Inside</p>'
    const outside = document.createElement('p')
    outside.textContent = 'Outside'
    document.body.append(container, outside)

    const range = document.createRange()
    range.setStart(outside.firstChild!, 0)
    range.setEnd(outside.firstChild!, 7)

    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    expect(getSelectionAnchor(container, selection)).toBeNull()

    selection.collapseToStart()
    expect(getSelectionAnchor(container, selection)).toBeNull()

    container.remove()
    outside.remove()
  })
})

describe('resolveHighlightRange', () => {
  it('uses exact position_start/position_end when they match the stored text', () => {
    const text = 'One two one two'
    expect(
      resolveHighlightRange(text, highlight({ id: 'h1', text: 'one', position_start: 8, position_end: 11 })),
    ).toEqual({ start: 8, end: 11 })
  })

  it('falls back to text matching when offsets are missing or stale', () => {
    const text = 'Alpha beta gamma'
    expect(resolveHighlightRange(text, highlight({ id: 'h1', text: 'beta' }))).toEqual({ start: 6, end: 10 })
    expect(
      resolveHighlightRange(text, highlight({ id: 'h2', text: 'gamma', position_start: 0, position_end: 5 })),
    ).toEqual({ start: 11, end: 16 })
  })
})

describe('applyHighlightsToHtml', () => {
  it('wraps a highlight spanning multiple inline elements without altering textContent', () => {
    const html = '<p>Hello <strong>brave new</strong> world</p>'
    const result = applyHighlightsToHtml(html, [
      highlight({ id: 'h1', text: 'brave new world', position_start: 6, position_end: 21, note: 'Key phrase' }),
    ])

    const div = document.createElement('div')
    div.innerHTML = result
    expect(div.textContent).toBe('Hello brave new world')

    const marks = Array.from(div.querySelectorAll('mark[data-highlight-id="h1"]'))
    expect(marks).toHaveLength(2)
    expect(marks.map((m) => m.textContent).join('')).toBe('brave new world')
    expect(marks[0].getAttribute('data-has-note')).toBe('true')
    expect(marks[0].getAttribute('role')).toBe('button')
  })

  it('restores multiple non-overlapping highlights in order', () => {
    const html = '<p>First sentence. Second sentence.</p>'
    const result = applyHighlightsToHtml(html, [
      highlight({ id: 'h2', text: 'Second', position_start: 16, position_end: 22 }),
      highlight({ id: 'h1', text: 'First', position_start: 0, position_end: 5 }),
    ])

    const div = document.createElement('div')
    div.innerHTML = result
    const marks = Array.from(div.querySelectorAll('mark.reader-highlight'))
    expect(marks.map((m) => [m.getAttribute('data-highlight-id'), m.textContent])).toEqual([
      ['h1', 'First'],
      ['h2', 'Second'],
    ])
  })

  it('returns the original html unchanged when there are no highlights', () => {
    const html = '<p>Plain text</p>'
    expect(applyHighlightsToHtml(html, [])).toBe(html)
  })
})
