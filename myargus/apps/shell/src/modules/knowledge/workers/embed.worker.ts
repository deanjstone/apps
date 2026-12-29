/* eslint-disable @typescript-eslint/no-explicit-any */
import { pipeline, env } from '@huggingface/transformers'

env.useBrowserCache = true
env.allowLocalModels = false

// Pipeline handles typed as any — HF Transformers v3 return union is too complex for TS inference
let embedder: any = null
let nerPipeline: any = null

interface InitMsg  { type: 'init'; model?: string }
interface EmbedMsg { type: 'embed'; id: string; text: string }
interface NERMsg   { type: 'ner';  id: string; text: string }
type InboundMsg = InitMsg | EmbedMsg | NERMsg

async function initEmbedder(model: string) {
  embedder = await pipeline('feature-extraction', model, {
    progress_callback: (info: Record<string, unknown>) => {
      if (info['status'] === 'progress') {
        self.postMessage({
          type: 'progress',
          name: info['name'] ?? info['file'] ?? '',
          loaded: info['loaded'] ?? 0,
          total: info['total'] ?? 0,
        })
      }
    },
  })
  self.postMessage({ type: 'ready' })
}

async function ensureNER() {
  if (!nerPipeline) {
    nerPipeline = await pipeline('token-classification', 'Xenova/bert-base-NER', {
      aggregation_strategy: 'simple',
    } as any)
  }
  return nerPipeline
}

self.addEventListener('message', async (event: MessageEvent<InboundMsg>) => {
  const msg = event.data

  if (msg.type === 'init') {
    try {
      await initEmbedder(msg.model ?? 'Xenova/nomic-embed-text-v1')
    } catch (err) {
      self.postMessage({ type: 'error', id: 'init', error: String(err) })
    }
    return
  }

  if (msg.type === 'embed') {
    if (!embedder) {
      self.postMessage({ type: 'error', id: msg.id, error: 'Embedder not initialized' })
      return
    }
    try {
      const output = await embedder(msg.text, { pooling: 'mean', normalize: true })
      const embedding = Array.from(output.data as Float32Array)
      self.postMessage({ type: 'embed_result', id: msg.id, embedding })
    } catch (err) {
      self.postMessage({ type: 'error', id: msg.id, error: String(err) })
    }
    return
  }

  if (msg.type === 'ner') {
    try {
      const ner = await ensureNER()
      const entities = await ner(msg.text)
      self.postMessage({ type: 'ner_result', id: msg.id, entities })
    } catch (err) {
      self.postMessage({ type: 'error', id: msg.id, error: String(err) })
    }
  }
})
