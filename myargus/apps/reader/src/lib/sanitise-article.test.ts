import { describe, expect, it } from 'vitest'
import { renderLinkPill } from './link-pill-html'
import { sanitiseArticleHtml } from './sanitise-article'

const pill = (href: string, label: string) => renderLinkPill({ href, label }, { variant: 'inline' })

describe('sanitiseArticleHtml and LinkPill markup', () => {
  it('keeps a geo: pill with its href and link-pill classes', () => {
    const out = sanitiseArticleHtml(pill('geo:-10.0,100.0', 'Example Town Hall'))
    expect(out).toContain('href="geo:-10.0,100.0"')
    expect(out).toContain('class="link-pill link-pill--location link-pill--inline"')
    expect(out).toContain('<svg class="link-pill__icon"')
    expect(out).toContain('<span class="link-pill__label">Example Town Hall</span>')
  })

  it('keeps a mention: pill with its href and kind classes', () => {
    const out = sanitiseArticleHtml(pill('mention:note/PROJECTS%2FStockade', 'Stockade'))
    expect(out).toContain('href="mention:note/PROJECTS%2FStockade"')
    expect(out).toContain('link-pill--mention link-pill--note')
  })

  it('keeps an https file pill', () => {
    const out = sanitiseArticleHtml(pill('https://example.com/survey.pdf', 'survey.pdf'))
    expect(out).toContain('href="https://example.com/survey.pdf"')
    expect(out).toContain('link-pill--file')
    expect(out).toContain('<span class="link-pill__sr">PDF file: </span>')
  })
})

describe('sanitiseArticleHtml link enhancement', () => {
  it('turns an https link into an inline url pill', () => {
    const out = sanitiseArticleHtml('<p>See <a href="https://example.com/post">the post</a>.</p>')
    expect(out).toContain('class="link-pill link-pill--url link-pill--inline"')
    expect(out).toContain('<span class="link-pill__label">the post</span>')
  })

  it('classifies a pdf link as a file pill', () => {
    const out = sanitiseArticleHtml('<a href="https://example.com/a/report.pdf">Report</a>')
    expect(out).toContain('link-pill--file')
  })

  it('keeps target and rel set by the author', () => {
    const out = sanitiseArticleHtml('<a href="https://example.com" target="_blank" rel="noopener">x</a>')
    expect(out).toContain('target="_blank"')
    expect(out).toContain('rel="noopener"')
  })

  it('leaves anchors, relative paths and mailto links as plain links', () => {
    const out = sanitiseArticleHtml('<a href="#top">Top</a><a href="/about">About</a><a href="mailto:a@example.com">Mail</a>')
    expect(out).not.toContain('link-pill')
    expect(out).toContain('href="#top"')
  })

  it('leaves an image link unchanged', () => {
    const out = sanitiseArticleHtml('<a href="https://example.com"><img src="https://example.com/i.png" alt="i"></a>')
    expect(out).not.toContain('link-pill')
  })

  it('still strips scripts, javascript: hrefs and event handlers', () => {
    const out = sanitiseArticleHtml(
      '<script>alert(1)</script><a href="javascript:alert(1)" onclick="x()">bad</a><a href="https://e.co" onmouseover="x()">ok</a>',
    )
    expect(out).not.toContain('<script')
    expect(out).not.toContain('javascript:')
    expect(out).not.toContain('onclick')
    expect(out).not.toContain('onmouseover')
  })

  it('keeps a quote-laden mention: href inside the href attribute', () => {
    const container = document.createElement('div')
    container.innerHTML = sanitiseArticleHtml(
      '<a href="geo:1,2" onclick="x()">Here</a><a href="mention:note/a&quot; onclick=&quot;x()">y</a>',
    )
    expect(container.querySelector('[onclick]')).toBeNull()
  })
})
