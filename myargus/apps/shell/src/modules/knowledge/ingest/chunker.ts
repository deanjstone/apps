import type { Message, Chunk } from '../types'

const TARGET_CHARS = 750 * 4   // ~750 tokens
const MIN_CHARS    = 500 * 4   // ~500 tokens — minimum before flushing

export function chunkMessages(chatId: string, messages: Message[]): Chunk[] {
  const chunks: Chunk[] = []
  let buffer: Message[] = []
  let bufferChars = 0
  let chunkIndex = 0

  function flush() {
    if (buffer.length === 0) return
    const text = buffer
      .map(m => `${m.role === 'human' ? 'Human' : 'Assistant'}: ${m.content}`)
      .join('\n\n')
    chunks.push({ id: `${chatId}:chunk:${chunkIndex}`, chatId, chunkIndex: chunkIndex++, text })
    buffer = []
    bufferChars = 0
  }

  for (const msg of messages) {
    const msgLen = msg.content.length + 12 // role prefix overhead

    // Oversized single message — split by words
    if (msgLen > TARGET_CHARS) {
      flush()
      const prefix = msg.role === 'human' ? 'Human' : 'Assistant'
      const words = msg.content.split(' ')
      let part = ''
      for (const word of words) {
        if (part.length + word.length + 1 > TARGET_CHARS && part.length >= MIN_CHARS) {
          chunks.push({
            id: `${chatId}:chunk:${chunkIndex}`,
            chatId,
            chunkIndex: chunkIndex++,
            text: `${prefix}: ${part.trim()}`,
          })
          part = word
        } else {
          part = part ? `${part} ${word}` : word
        }
      }
      if (part) {
        buffer.push({ role: msg.role, content: part.trim() })
        bufferChars += part.length + 12
      }
      continue
    }

    if (bufferChars + msgLen > TARGET_CHARS && bufferChars >= MIN_CHARS) {
      flush()
    }

    buffer.push(msg)
    bufferChars += msgLen
  }

  flush()
  return chunks
}
