// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { detectFormat, parseChatGPTJson, parseClaudeJson, parseClaudeMarkdown } from './parser'

// Parsers fall back to "today" for undated input.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-11T12:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('detectFormat', () => {
  it('treats any .md file as a Claude markdown export', () => {
    expect(detectFormat('chat.md', 'not even markdown')).toBe('claude')
  })

  it('detects a ChatGPT conversations.json array and a single conversation object', () => {
    expect(detectFormat('conversations.json', JSON.stringify([{ mapping: {} }]))).toBe('chatgpt-json')
    expect(detectFormat('one.json', JSON.stringify({ id: 'c1', mapping: {} }))).toBe('chatgpt-json')
  })

  it('detects a Claude JSON export by uuid and chat_messages', () => {
    expect(detectFormat('export.json', JSON.stringify([{ uuid: 'u1', chat_messages: [] }]))).toBe('claude-json')
  })

  it('returns unknown for invalid JSON, unrecognised JSON, empty arrays and other extensions', () => {
    expect(detectFormat('bad.json', '{nope')).toBe('unknown')
    expect(detectFormat('other.json', JSON.stringify({ hello: 'world' }))).toBe('unknown')
    expect(detectFormat('empty.json', '[]')).toBe('unknown')
    expect(detectFormat('mapping-no-id.json', JSON.stringify({ mapping: {} }))).toBe('unknown')
    expect(detectFormat('chat.txt', 'Human: hi')).toBe('unknown')
  })
})

describe('parseClaudeMarkdown', () => {
  it('reads the H1 title, dated filename and role markers, stripping ** from "**Assistant:**"', () => {
    const content = [
      '# Planning the trip',
      'preamble before any role is ignored',
      'Human: where should we go?',
      'somewhere warm',
      '**Assistant:** Try Lisbon.',
      '',
      'It is sunny.',
      '**human**:',
      'thanks',
    ].join('\n')

    const { node, messages } = parseClaudeMarkdown('2026-05-01 - trip.md', content)

    expect(node).toEqual({
      id: expect.stringMatching(/^claude:2026-05-01:planning-the-trip:[0-9a-f]{8}$/),
      title: 'Planning the trip',
      date: '2026-05-01',
      source: 'claude',
      summary: 'Try Lisbon.\n\nIt is sunny.',
      tags: [],
    })
    expect(messages).toEqual([
      { role: 'human', content: 'where should we go?\nsomewhere warm' },
      { role: 'assistant', content: 'Try Lisbon.\n\nIt is sunny.' },
      { role: 'human', content: 'thanks' },
    ])
  })

  it.each([
    ['**Human**:', 'human'],
    ['**Human:**', 'human'],
    ['Human:', 'human'],
    ['**human:**', 'human'],
  ])('parses the role marker %s as %s with no ** left in the text', (marker, role) => {
    const { messages } = parseClaudeMarkdown('trip.md', `${marker} hello there`)
    expect(messages).toEqual([{ role, content: 'hello there' }])
  })

  it('gives two different conversations with the same date and title different ids', () => {
    const first = parseClaudeMarkdown('2026-05-01 - Garden.md', '# Garden\n\nHuman: beds?\n\nAssistant: raised.')
    const second = parseClaudeMarkdown('2026-05-01 - Garden.md', '# Garden\n\nHuman: paths?\n\nAssistant: gravel.')
    expect(first.node.id).not.toBe(second.node.id)
    expect(first.node.title).toBe(second.node.title)
    expect(first.node.date).toBe(second.node.date)
  })

  it('gives a re-imported file the same id', () => {
    const content = '# Garden\n\nHuman: beds?\n\nAssistant: raised.'
    const once = parseClaudeMarkdown('2026-05-01 - Garden.md', content)
    const again = parseClaudeMarkdown('2026-05-01 - Garden.md', content)
    expect(again.node.id).toBe(once.node.id)
  })

  it('keeps the same id when messages are appended to a conversation', () => {
    const initial = parseClaudeMarkdown(
      '2026-05-01 - Garden.md',
      '# Garden\n\nHuman: beds?\n\nAssistant: raised.',
    )
    const grown = parseClaudeMarkdown(
      '2026-05-01 - Garden.md',
      '# Garden\n\nHuman: beds?\n\nAssistant: raised.\n\nHuman: wood?\n\nAssistant: cedar.',
    )
    expect(grown.node.id).toBe(initial.node.id)
    expect(grown.legacyId).toBe(initial.legacyId)
  })

  it('keeps the pre-digest id as legacyId so stored chats can still be matched', () => {
    const { legacyId } = parseClaudeMarkdown('2026-05-01 - Garden.md', '# Garden\n\nHuman: beds?')
    expect(legacyId).toBe('claude:2026-05-01:garden')
  })

  it('falls back to the filename without its date prefix, today, and the title as summary', () => {
    const { node, messages } = parseClaudeMarkdown('Some Notes!.md', 'Human: only a question')
    expect(node.title).toBe('Some Notes!')
    expect(node.date).toBe('2026-10-11')
    expect(node.id).toMatch(/^claude:2026-10-11:some-notes:[0-9a-f]{8}$/)
    expect(node.summary).toBe('Some Notes!')
    expect(messages).toEqual([{ role: 'human', content: 'only a question' }])
  })

  it('strips a dated filename prefix with an en or em dash and drops empty turns', () => {
    const { node, messages } = parseClaudeMarkdown('2026-01-02 — Title Here.md', 'Human:\n\nAssistant: ok')
    expect(node.title).toBe('Title Here')
    expect(node.date).toBe('2026-01-02')
    expect(messages).toEqual([{ role: 'assistant', content: 'ok' }])
  })

  it('caps the summary at 500 chars and the id slug at 60, after trimming dashes', () => {
    const longTitle = 'word '.repeat(30)
    const { node } = parseClaudeMarkdown('x.md', `# ${longTitle}\nAssistant: ${'a'.repeat(600)}`)
    expect(node.summary).toHaveLength(500)
    expect(node.id).toMatch(new RegExp(`^claude:2026-10-11:${'word-'.repeat(12)}:[0-9a-f]{8}$`))
  })
})

describe('parseChatGPTJson', () => {
  const conversation = {
    id: 'conv-1',
    title: 'Recipes',
    create_time: 1_767_225_600, // 2026-01-01T00:00:00Z
    mapping: {
      root: { id: 'root', message: null, parent: null, children: ['sys'] },
      sys: {
        id: 'sys',
        message: { author: { role: 'system' }, content: { content_type: 'text', parts: ['be nice'] }, create_time: null },
        parent: 'root',
        children: ['u1'],
      },
      u1: {
        id: 'u1',
        message: { author: { role: 'user' }, content: { content_type: 'text', parts: ['soup?', { image: true }] }, create_time: null },
        parent: 'sys',
        children: ['a-old', 'a1'],
      },
      'a-old': {
        id: 'a-old',
        message: { author: { role: 'assistant' }, content: { content_type: 'text', parts: ['old branch'] }, create_time: null },
        parent: 'u1',
        children: [],
      },
      a1: {
        id: 'a1',
        message: { author: { role: 'assistant' }, content: { content_type: 'text', parts: ['Try ', 'minestrone'] }, create_time: null },
        parent: 'u1',
        children: ['blank'],
      },
      blank: {
        id: 'blank',
        message: { author: { role: 'user' }, content: { content_type: 'text', parts: ['   '] }, create_time: null },
        parent: 'a1',
        children: [],
      },
    },
  }

  it('walks the latest branch from the root, keeping user and assistant text only', () => {
    expect(parseChatGPTJson([conversation])).toEqual([
      {
        node: {
          id: 'conv-1',
          title: 'Recipes',
          date: '2026-01-01',
          source: 'chatgpt',
          summary: 'Try \nminestrone',
          tags: [],
        },
        messages: [
          { role: 'human', content: 'soup?' },
          { role: 'assistant', content: 'Try \nminestrone' },
        ],
      },
    ])
  })

  it('accepts a single conversation object and falls back to Untitled, today and the title summary', () => {
    const [parsed] = parseChatGPTJson({
      id: 'conv-2',
      mapping: { root: { id: 'root', message: null, parent: null, children: [] } },
    })
    expect(parsed.node).toMatchObject({ id: 'conv-2', title: 'Untitled', date: '2026-10-11', summary: 'Untitled' })
    expect(parsed.messages).toEqual([])
  })

  it('stops walking at a missing child and tolerates a message without parts', () => {
    const [parsed] = parseChatGPTJson({
      id: 'conv-3',
      title: 't',
      create_time: 0,
      mapping: {
        root: {
          id: 'root',
          message: { author: { role: 'user' }, content: { content_type: 'text' }, create_time: null },
          parent: null,
          children: ['gone'],
        },
      },
    })
    expect(parsed.node.date).toBe('2026-10-11')
    expect(parsed.messages).toEqual([])
  })

  it('returns nothing for data that is not a conversation', () => {
    expect(parseChatGPTJson(null)).toEqual([])
    expect(parseChatGPTJson({ hello: 'world' })).toEqual([])
  })
})

describe('parseClaudeJson', () => {
  it('maps each conversation, keeping non-empty human and assistant messages', () => {
    const [parsed] = parseClaudeJson([
      {
        uuid: 'u-1',
        name: 'Garden',
        summary: 'About tomatoes',
        created_at: '2026-03-04T05:06:07.000Z',
        chat_messages: [
          { uuid: 'm1', text: ' tomatoes? ', sender: 'human', created_at: '' },
          { uuid: 'm2', text: '', sender: 'assistant', created_at: '' },
          { uuid: 'm3', text: 'system note', sender: 'system', created_at: '' },
          { uuid: 'm4', sender: 'assistant', created_at: '' },
          { uuid: 'm5', text: 'Water daily.', sender: 'assistant', created_at: '' },
        ],
      },
    ])
    expect(parsed).toEqual({
      node: { id: 'u-1', title: 'Garden', date: '2026-03-04', source: 'claude', summary: 'About tomatoes', tags: [] },
      messages: [
        { role: 'human', content: 'tomatoes?' },
        { role: 'assistant', content: 'Water daily.' },
      ],
    })
  })

  it('falls back to Untitled, today, the first assistant reply, then the title', () => {
    const [withReply, withoutMessages] = parseClaudeJson([
      { uuid: 'u-2', summary: '', chat_messages: [{ uuid: 'm', text: 'reply', sender: 'assistant', created_at: '' }] },
      { uuid: 'u-3', name: 'Empty' },
    ])
    expect(withReply.node).toMatchObject({ title: 'Untitled', date: '2026-10-11', summary: 'reply' })
    expect(withoutMessages.node.summary).toBe('Empty')
    expect(withoutMessages.messages).toEqual([])
  })

  it('returns nothing for data that is not an array', () => {
    expect(parseClaudeJson({ uuid: 'u' })).toEqual([])
  })
})
