// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chunkMessages } from './chunker'
import type { Message } from '../types'

const human = (content: string): Message => ({ role: 'human', content })
const assistant = (content: string): Message => ({ role: 'assistant', content })

// n words of "word" joined by spaces: 5n - 1 chars.
const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ')

describe('chunkMessages', () => {
  it('returns no chunks for no messages', () => {
    expect(chunkMessages('c1', [])).toEqual([])
  })

  it('joins short messages into one chunk with role prefixes', () => {
    expect(chunkMessages('c1', [human('hi'), assistant('hello')])).toEqual([
      { id: 'c1:chunk:0', chatId: 'c1', chunkIndex: 0, text: 'Human: hi\n\nAssistant: hello' },
    ])
  })

  it('flushes once the buffer holds the minimum and the next message would pass the target', () => {
    // 2100 + 12 chars buffered (>= 2000 min); adding 1000 + 12 more passes the 3000 target.
    const chunks = chunkMessages('c1', [human('a'.repeat(2100)), assistant('b'.repeat(1000))])
    expect(chunks.map(c => c.text)).toEqual([`Human: ${'a'.repeat(2100)}`, `Assistant: ${'b'.repeat(1000)}`])
    expect(chunks.map(c => c.id)).toEqual(['c1:chunk:0', 'c1:chunk:1'])
  })

  it('keeps buffering past the target while the buffer is under the minimum', () => {
    // 1500 + 12 buffered (< 2000 min), so a 1600-char message joins it even though the total passes 3000.
    const chunks = chunkMessages('c1', [human('a'.repeat(1500)), assistant('b'.repeat(1600))])
    expect(chunks).toHaveLength(1)
    expect(chunks[0].text).toBe(`Human: ${'a'.repeat(1500)}\n\nAssistant: ${'b'.repeat(1600)}`)
  })

  it('splits an oversized message by words and carries the remainder into the buffer', () => {
    // 1000 words = 4999 chars: one ~3000-char part is emitted, the rest is buffered with what follows.
    const chunks = chunkMessages('c1', [human('intro'), assistant(words(1000)), human('after')])
    expect(chunks.map(c => c.chunkIndex)).toEqual([0, 1, 2])
    expect(chunks[0].text).toBe('Human: intro')
    expect(chunks[1].text).toBe(`Assistant: ${words(600)}`)
    expect(chunks[2].text).toBe(`Assistant: ${words(400)}\n\nHuman: after`)
  })

  it('emits as many target-sized parts as fit and flushes the remainder at the end', () => {
    // 1300 words: two 600-word parts (2999 chars each), then a 100-word remainder.
    const chunks = chunkMessages('c1', [human(words(1300))])
    expect(chunks.map(c => c.text)).toEqual([`Human: ${words(600)}`, `Human: ${words(600)}`, `Human: ${words(100)}`])
  })

  it('cannot split an oversized message with no spaces', () => {
    const blob = 'x'.repeat(5000)
    expect(chunkMessages('c1', [assistant(blob)])).toEqual([
      { id: 'c1:chunk:0', chatId: 'c1', chunkIndex: 0, text: `Assistant: ${blob}` },
    ])
  })
})
