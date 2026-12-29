export interface TextSelectionAnchor {
  text: string
  positionStart: number
  positionEnd: number
}

export interface HighlightSpan {
  id: string
  text: string
  position_start: number | null
  position_end: number | null
  note: string | null
}

/**
 * Computes character offsets relative to `container.textContent` for the active
 * selection, trimming surrounding whitespace. Returns null when the selection
 * is collapsed, empty, or extends outside `container`.
 */
export function getSelectionAnchor(
  container: HTMLElement,
  selection: Selection | null,
): TextSelectionAnchor | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null

  const range = selection.getRangeAt(0)
  if (range.collapsed) return null
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
    return null
  }

  const selectedRaw = range.toString()
  const text = selectedRaw.trim()
  if (!text) return null

  const beforeRange = document.createRange()
  beforeRange.selectNodeContents(container)
  beforeRange.setEnd(range.startContainer, range.startOffset)
  const rawStart = beforeRange.toString().length

  const leadingWs = selectedRaw.match(/^\s*/)?.[0].length ?? 0
  const trailingWs = selectedRaw.match(/\s*$/)?.[0].length ?? 0
  const positionStart = rawStart + leadingWs
  const positionEnd = rawStart + selectedRaw.length - trailingWs
  if (positionEnd <= positionStart) return null

  return { text, positionStart, positionEnd }
}

/**
 * Resolves a stored highlight to a `[start, end)` range inside `fullText`,
 * preferring stored character offsets when they still match `highlight.text`
 * and falling back to an exact text search otherwise.
 */
export function resolveHighlightRange(
  fullText: string,
  highlight: HighlightSpan,
): { start: number; end: number } | null {
  const { position_start: start, position_end: end, text } = highlight
  if (
    start !== null &&
    end !== null &&
    start >= 0 &&
    end <= fullText.length &&
    start < end &&
    fullText.slice(start, end) === text
  ) {
    return { start, end }
  }

  if (!text) return null
  const idx = fullText.indexOf(text)
  if (idx === -1) return null
  return { start: idx, end: idx + text.length }
}

interface ResolvedSpan {
  highlight: HighlightSpan
  start: number
  end: number
}

/**
 * Wraps resolved highlights in `<mark class="reader-highlight" ...>` elements
 * without altering the container's `textContent` offsets.
 */
export function applyHighlightsToHtml(html: string, highlights: HighlightSpan[]): string {
  if (!html || highlights.length === 0) return html

  const container = document.createElement('div')
  container.innerHTML = html
  const fullText = container.textContent ?? ''
  if (!fullText) return html

  const resolved: ResolvedSpan[] = []
  for (const h of highlights) {
    const range = resolveHighlightRange(fullText, h)
    if (range) resolved.push({ highlight: h, ...range })
  }
  if (resolved.length === 0) return html

  resolved.sort((a, b) => a.start - b.start || a.end - b.end)

  // Clamp overlapping spans so marks never nest or duplicate text.
  const nonOverlapping: ResolvedSpan[] = []
  let cursor = 0
  for (const span of resolved) {
    const start = Math.max(span.start, cursor)
    if (start >= span.end) continue
    nonOverlapping.push({ highlight: span.highlight, start, end: span.end })
    cursor = span.end
  }
  if (nonOverlapping.length === 0) return html

  const textNodes: { node: Text; start: number; end: number }[] = []
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  let offset = 0
  let current = walker.nextNode()
  while (current) {
    const node = current as Text
    const len = node.nodeValue?.length ?? 0
    if (len > 0) {
      textNodes.push({ node, start: offset, end: offset + len })
      offset += len
    }
    current = walker.nextNode()
  }

  for (const { node, start: nodeStart, end: nodeEnd } of textNodes) {
    const overlapping = nonOverlapping.filter((s) => s.start < nodeEnd && s.end > nodeStart)
    if (overlapping.length === 0) continue

    const value = node.nodeValue ?? ''
    const fragment = document.createDocumentFragment()
    let localCursor = 0

    for (const span of overlapping) {
      const sliceStart = Math.max(span.start - nodeStart, localCursor)
      const sliceEnd = Math.min(span.end - nodeStart, value.length)
      if (sliceStart > localCursor) {
        fragment.appendChild(document.createTextNode(value.slice(localCursor, sliceStart)))
      }
      if (sliceEnd > sliceStart) {
        const mark = document.createElement('mark')
        mark.className = 'reader-highlight'
        mark.setAttribute('data-highlight-id', span.highlight.id)
        mark.setAttribute('data-has-note', span.highlight.note ? 'true' : 'false')
        mark.setAttribute('role', 'button')
        mark.setAttribute('tabindex', '0')
        const preview = span.highlight.text.length > 60
          ? `${span.highlight.text.slice(0, 60)}…`
          : span.highlight.text
        mark.setAttribute(
          'aria-label',
          span.highlight.note ? `Highlight with note: ${preview}` : `Highlight: ${preview}`,
        )
        mark.textContent = value.slice(sliceStart, sliceEnd)
        fragment.appendChild(mark)
        localCursor = sliceEnd
      }
    }

    if (localCursor < value.length) {
      fragment.appendChild(document.createTextNode(value.slice(localCursor)))
    }
    node.parentNode?.replaceChild(fragment, node)
  }

  return container.innerHTML
}
