import type { ReactNode } from 'react'

// A small markdown renderer for a role's note (the vault note the discovery run writes):
// headings, paragraphs, bullet and numbered lists, fenced code, blockquotes, the Obsidian
// callout the note uses for the listing, and inline bold, code and links. It builds React
// elements and never sets HTML, so the text of a listing can't inject markup; only http(s)
// links are linked.

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'code'; text: string }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'callout'; title: string; blocks: Block[] }

const BULLET = /^\s*[-*]\s+(.*)$/
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/
const HEADING = /^(#{1,4})\s+(.*)$/
const QUOTE = /^\s*>\s?(.*)$/
const CALLOUT = /^\[!(\w+)\][-+]?\s*(.*)$/

export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

/** Drops the YAML block at the very top of a note; the table already shows those fields. */
export function stripFrontmatter(markdown: string): string {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
}

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const blocks: Block[] = []
  let paragraph: string[] = []

  const flushParagraph = () => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
    paragraph = []
  }

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    if (line.trimStart().startsWith('```')) {
      flushParagraph()
      const code: string[] = []
      index++
      while (index < lines.length && !lines[index].trimStart().startsWith('```')) {
        code.push(lines[index])
        index++
      }
      blocks.push({ kind: 'code', text: code.join('\n') })
      continue
    }
    if (QUOTE.test(line)) {
      flushParagraph()
      const quoted: string[] = []
      while (index < lines.length && QUOTE.test(lines[index])) {
        quoted.push(QUOTE.exec(lines[index])![1])
        index++
      }
      index--
      const callout = CALLOUT.exec(quoted[0].trim())
      if (callout) {
        const title = callout[2].trim() || callout[1].charAt(0).toUpperCase() + callout[1].slice(1)
        blocks.push({ kind: 'callout', title, blocks: parseBlocks(quoted.slice(1).join('\n')) })
      } else {
        blocks.push({ kind: 'quote', blocks: parseBlocks(quoted.join('\n')) })
      }
      continue
    }
    if (line.trim() === '') {
      flushParagraph()
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      flushParagraph()
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] })
      continue
    }
    const bullet = BULLET.exec(line)
    const numbered = bullet ? null : NUMBERED.exec(line)
    const item = bullet ?? numbered
    if (item) {
      flushParagraph()
      const ordered = numbered !== null
      const last = blocks[blocks.length - 1]
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item[1])
      else blocks.push({ kind: 'list', ordered, items: [item[1]] })
      continue
    }
    paragraph.push(line.trim())
  }
  flushParagraph()
  return blocks
}

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g
const LINK = /^\[([^\]]+)\]\(([^)\s]+)\)$/

function renderInline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
          {part.slice(1, -1)}
        </code>
      )
    }
    const link = LINK.exec(part)
    if (link) {
      const href = safeHref(link[2])
      if (href === null) return part
      return (
        <a key={index} href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline">
          {link[1]}
        </a>
      )
    }
    return part
  })
}

const HEADING_CLASS: Record<number, string> = {
  1: 'text-base font-semibold',
  2: 'text-base font-semibold',
  3: 'text-sm font-semibold',
  4: 'text-sm font-medium',
}

// The page owns h1 and the role's title is the pane's h2, so the note's headings start at h3.
const HEADING_TAGS = ['h3', 'h4', 'h5'] as const

function renderBlocks(blocks: Block[]): ReactNode[] {
  return blocks.map((block, index) => {
    switch (block.kind) {
      case 'heading': {
        const Tag = HEADING_TAGS[Math.max(block.level - 2, 0)]
        return (
          <Tag key={index} className={HEADING_CLASS[block.level]}>
            {renderInline(block.text)}
          </Tag>
        )
      }
      case 'paragraph':
        return <p key={index}>{renderInline(block.text)}</p>
      case 'list': {
        const Tag = block.ordered ? 'ol' : 'ul'
        return (
          <Tag key={index} className={`space-y-1 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'}`}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item)}</li>
            ))}
          </Tag>
        )
      }
      case 'code':
        return (
          <pre key={index} className="overflow-x-auto rounded-md border border-border bg-muted p-3 font-mono text-2xs">
            {block.text}
          </pre>
        )
      case 'quote':
        return (
          <blockquote key={index} className="space-y-3 border-l-2 border-border pl-4 text-muted-foreground">
            {renderBlocks(block.blocks)}
          </blockquote>
        )
      case 'callout':
        return (
          <details key={index} className="rounded-lg border border-border bg-muted/40 px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium">{block.title}</summary>
            <div className="mt-3 space-y-3">{renderBlocks(block.blocks)}</div>
          </details>
        )
    }
  })
}

export function RoleNote({ source }: { source: string }) {
  const blocks = parseBlocks(stripFrontmatter(source))
  // The role's title is the pane's heading already, so the note's own first H1 is dropped.
  const body = blocks[0]?.kind === 'heading' && blocks[0].level === 1 ? blocks.slice(1) : blocks
  if (body.length === 0) return null

  return <div className="space-y-3 text-sm text-foreground">{renderBlocks(body)}</div>
}
