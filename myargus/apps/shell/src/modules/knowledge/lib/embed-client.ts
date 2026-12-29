import EmbedWorker from '../workers/embed.worker?worker'
import type { Entity } from '../types'
import { getEmbedModel } from './settings'

type NERToken = { word: string; entity_group: string; score: number }

type WorkerResponse =
  | { type: 'ready' }
  | { type: 'progress'; name: string; loaded: number; total: number }
  | { type: 'embed_result'; id: string; embedding: number[] }
  | { type: 'ner_result'; id: string; entities: NERToken[] }
  | { type: 'error'; id: string; error: string }

type PendingHandler = {
  resolve: (value: unknown) => void
  reject: (err: Error) => void
}

export type ProgressCallback = (name: string, loaded: number, total: number) => void

class EmbedClient {
  private worker?: Worker
  private pending = new Map<string, PendingHandler>()
  private markReady!: () => void
  private markFailed!: (error: Error) => void
  ready!: Promise<void>
  onProgress: ProgressCallback | null = null
  latestProgress: { name: string; loaded: number; total: number } | null = null

  constructor() {
    this.resetReady()
  }

  // A fresh ready promise per worker, so a failed start can be retried. The catch keeps a start with no
  // search waiting on it from raising an unhandled rejection.
  private resetReady(): void {
    this.ready = new Promise<void>((resolve, reject) => {
      this.markReady = resolve
      this.markFailed = reject
    })
    this.ready.catch(() => {})
  }

  // Loading the model is costly, so only a page or call that embeds starts it.
  start(): void {
    if (this.worker) return
    this.resetReady()
    this.worker = new EmbedWorker()
    this.worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data
      if (msg.type === 'ready') {
        this.latestProgress = null
        this.markReady()
        return
      }
      if (msg.type === 'error' && msg.id === 'init') {
        this.worker?.terminate()
        this.worker = undefined
        this.latestProgress = null
        this.markFailed(new Error(msg.error))
        return
      }
      if (msg.type === 'progress') {
        this.latestProgress = { name: msg.name, loaded: msg.loaded, total: msg.total }
        this.onProgress?.(msg.name, msg.loaded, msg.total)
        return
      }
      const handler = this.pending.get(msg.id)
      if (!handler) return
      this.pending.delete(msg.id)
      if (msg.type === 'embed_result') {
        handler.resolve(msg.embedding)
      } else if (msg.type === 'ner_result') {
        handler.resolve(msg.entities)
      } else {
        handler.reject(new Error(msg.error))
      }
    })
    this.worker.postMessage({ type: 'init', model: getEmbedModel() })
  }

  async embed(text: string): Promise<number[]> {
    this.start()
    await this.ready
    const id = crypto.randomUUID()
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
      this.worker!.postMessage({ type: 'embed', id, text })
    })
  }

  async nerEntities(text: string): Promise<Entity[]> {
    this.start()
    await this.ready
    const id = crypto.randomUUID()
    const tokens = await new Promise<NERToken[]>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
      this.worker!.postMessage({ type: 'ner', id, text })
    })
    return tokens.map(t => ({
      id: `${t.entity_group}:${t.word.toLowerCase().replace(/\s+/g, '-')}`,
      label: t.word,
      type: t.entity_group as Entity['type'],
      aliases: [],
    }))
  }
}

export const embedClient = new EmbedClient()
