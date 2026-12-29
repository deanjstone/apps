import DOMPurify from 'dompurify'
import { classify } from './link-pill-core'
import { renderLinkPill } from './link-pill-html'

// DOMPurify's default allowlist plus `geo:` and `mention:`, so a LinkPill keeps its href.
const ALLOWED_URI_REGEXP =
  /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|geo|mention):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i

const SANITISE_CONFIG = {
  FORBID_TAGS: ['script', 'style', 'iframe'],
  ADD_ATTR: ['target'],
  ALLOWED_URI_REGEXP,
}

function sanitise(html: string): string {
  return DOMPurify.sanitize(html, SANITISE_CONFIG)
}

// Replaces each classified link with a LinkPill. Links wrapping images, and
// links whose href is not a pill kind, stay as the author wrote them.
function enhanceLinks(html: string): string {
  const template = document.createElement('template')
  template.innerHTML = html

  template.content.querySelectorAll('a[href]').forEach(anchor => {
    const href = anchor.getAttribute('href') ?? ''
    const label = (anchor.textContent ?? '').trim()
    if (!label || anchor.querySelector('img, picture, svg')) return
    if (classify(href).kind === 'none') return

    const pill = document.createElement('template')
    pill.innerHTML = renderLinkPill({ href, label }, { variant: 'inline' })
    const pillAnchor = pill.content.querySelector('a')
    if (!pillAnchor) return
    for (const name of ['target', 'rel']) {
      const value = anchor.getAttribute(name)
      if (value !== null) pillAnchor.setAttribute(name, value)
    }
    anchor.replaceWith(pill.content)
  })

  return template.innerHTML
}

// The pills are built from sanitised input and then sanitised again, so the
// result never depends on renderLinkPill being the only trusted producer.
export function sanitiseArticleHtml(html: string): string {
  return sanitise(enhanceLinks(sanitise(html)))
}
