import type { Message, ParsedChat, ChatNode } from '../types'

export type Format = 'claude' | 'chatgpt-json' | 'claude-json' | 'unknown'

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
}

function dateFromFilename(filename: string): string {
  return filename.match(/(\d{4}-\d{2}-\d{2})/)?.[1] ?? new Date().toISOString().slice(0, 10)
}

export function detectFormat(filename: string, content: string): Format {
  if (filename.endsWith('.md')) return 'claude'
  if (filename.endsWith('.json')) {
    try {
      const data = JSON.parse(content)
      if (Array.isArray(data) && data.length > 0 && data[0]?.mapping) return 'chatgpt-json'
      if (data?.mapping && data?.id) return 'chatgpt-json'
      if (Array.isArray(data) && data.length > 0 && data[0]?.uuid && Array.isArray(data[0]?.chat_messages)) return 'claude-json'
    } catch { /* not valid JSON */ }
  }
  return 'unknown'
}

// Short FNV-1a digest of the opening message, so two conversations sharing a date and title get
// different ids while a re-import of the same conversation with new messages keeps its id.
function digestOpening(messages: Message[]): string {
  const opening = messages.length > 0 ? [messages[0]] : []
  let hash = 0x811c9dc5
  for (const char of JSON.stringify(opening)) {
    hash ^= char.charCodeAt(0)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

export function parseClaudeMarkdown(filename: string, content: string): ParsedChat {
  const h1 = content.match(/^#\s+(.+)$/m)?.[1]?.trim()
  const rawTitle = filename.replace(/\.md$/, '').replace(/^\d{4}-\d{2}-\d{2}\s*[-–—]\s*/, '')
  const title = h1 ?? rawTitle
  const date = dateFromFilename(filename)

  const messages: Message[] = []
  const lines = content.split('\n')
  let currentRole: 'human' | 'assistant' | null = null
  const buffer: string[] = []

  function flush() {
    if (!currentRole || buffer.length === 0) return
    const text = buffer.join('\n').trim()
    if (text) messages.push({ role: currentRole, content: text })
    buffer.length = 0
  }

  for (const line of lines) {
    // Matches: "Human:", "**Human:**", "**Human**:", "Assistant:", "**Assistant:**", "**Assistant**:"
    const m = line.match(/^(?:\*\*)?(Human|Assistant)(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*)$/i)
    if (m) {
      flush()
      currentRole = m[1].toLowerCase() === 'human' ? 'human' : 'assistant'
      if (m[2].trim()) buffer.push(m[2].trim())
    } else if (currentRole !== null) {
      buffer.push(line)
    }
  }
  flush()

  const legacyId = `claude:${date}:${slugify(title)}`
  const id = `${legacyId}:${digestOpening(messages)}`
  const summary = (messages.find(m => m.role === 'assistant')?.content ?? title).slice(0, 500)

  const node: ChatNode = { id, title, date, source: 'claude', summary, tags: [] }
  return { node, messages, legacyId }
}

interface ChatGPTNode {
  id: string
  message: {
    author: { role: string }
    content: { content_type: string; parts: unknown[] }
    create_time: number | null
  } | null
  parent: string | null
  children: string[]
}

interface ChatGPTConversation {
  id: string
  title: string
  create_time: number
  mapping: Record<string, ChatGPTNode>
}

function parseChatGPTConversation(conv: ChatGPTConversation): ParsedChat {
  const title = conv.title ?? 'Untitled'
  const date = conv.create_time
    ? new Date(conv.create_time * 1000).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10)

  const nodes = Object.values(conv.mapping)
  let current = nodes.find(n => n.parent === null)

  const messages: Message[] = []
  while (current) {
    const msg = current.message
    if (msg && (msg.author.role === 'user' || msg.author.role === 'assistant')) {
      const text = (msg.content.parts ?? [])
        .filter((p): p is string => typeof p === 'string')
        .join('\n')
        .trim()
      if (text) {
        messages.push({
          role: msg.author.role === 'user' ? 'human' : 'assistant',
          content: text,
        })
      }
    }
    const nextId = current.children[current.children.length - 1]
    if (!nextId) break
    current = conv.mapping[nextId]
  }

  const id = conv.id
  const summary = (messages.find(m => m.role === 'assistant')?.content ?? title).slice(0, 500)
  const node: ChatNode = { id, title, date, source: 'chatgpt', summary, tags: [] }
  return { node, messages }
}

export function parseChatGPTJson(data: unknown): ParsedChat[] {
  if (Array.isArray(data)) {
    return data.map(c => parseChatGPTConversation(c as ChatGPTConversation))
  }
  if (typeof data === 'object' && data !== null && 'mapping' in data) {
    return [parseChatGPTConversation(data as ChatGPTConversation)]
  }
  return []
}

interface ClaudeExportMessage {
  uuid: string
  text: string
  sender: 'human' | 'assistant'
  created_at: string
}

interface ClaudeExportConversation {
  uuid: string
  name: string
  summary?: string
  created_at: string
  chat_messages: ClaudeExportMessage[]
}

function parseClaudeExportConversation(conv: ClaudeExportConversation): ParsedChat {
  const title = conv.name ?? 'Untitled'
  const date = conv.created_at
    ? new Date(conv.created_at).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10)

  const messages: Message[] = (conv.chat_messages ?? [])
    .filter(m => m.sender === 'human' || m.sender === 'assistant')
    .map(m => ({ role: m.sender, content: (m.text ?? '').trim() }))
    .filter(m => m.content.length > 0)

  const id = conv.uuid
  const summary = (conv.summary || messages.find(m => m.role === 'assistant')?.content || title).slice(0, 500)
  const node: ChatNode = { id, title, date, source: 'claude', summary, tags: [] }
  return { node, messages }
}

export function parseClaudeJson(data: unknown): ParsedChat[] {
  if (!Array.isArray(data)) return []
  return data.map(c => parseClaudeExportConversation(c as ClaudeExportConversation))
}
