import { describe, expect, it, vi } from 'vitest'
import { readCsvsFromZip } from './zip.ts'
import { zipWithCsvs } from './test-support/zip.ts'

describe('readCsvsFromZip', () => {
  it('stops inflating as soon as the real size passes the cap, even when the header lies', async () => {
    const archive = await zipWithCsvs([
      { name: 'big.csv', text: 'hello world', declaredUncompressedSize: 10 },
    ])
    let chunksPulled = 0
    let cancelled = false
    const chunk = new Uint8Array(512).fill(65)
    class FakeDecompressionStream {
      readable: ReadableStream<Uint8Array>
      writable: WritableStream<Uint8Array>
      constructor() {
        let count = 0
        this.readable = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (count >= 100) {
              controller.close()
              return
            }
            count += 1
            chunksPulled += 1
            controller.enqueue(chunk)
          },
          cancel() {
            cancelled = true
          },
        })
        this.writable = new WritableStream<Uint8Array>()
      }
    }
    vi.stubGlobal('DecompressionStream', FakeDecompressionStream)
    try {
      await expect(readCsvsFromZip(archive, 1024)).rejects.toThrow(/too large/)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(cancelled).toBe(true)
    expect(chunksPulled).toBeLessThan(10)
  })
})
