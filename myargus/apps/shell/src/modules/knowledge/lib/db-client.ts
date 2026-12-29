import DBWorker from '../workers/db.worker?worker'
import { DBStore, type Queryable } from './db-store'

type WorkerResponse =
  | { type: 'ready' }
  | { type: 'result'; id: string; rows: unknown[] }
  | { type: 'error'; id: string; error: string }

type PendingHandler = {
  resolve: (rows: unknown[]) => void
  reject: (err: Error) => void
}

class WorkerTransport implements Queryable {
  private worker: Worker
  private pending = new Map<string, PendingHandler>()
  private readyResolve!: () => void
  readonly ready: Promise<void>

  constructor() {
    this.ready = new Promise(resolve => { this.readyResolve = resolve })
    this.worker = new DBWorker()
    this.worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data
      if (msg.type === 'ready') {
        this.readyResolve()
        return
      }
      const handler = this.pending.get(msg.id)
      if (!handler) return
      this.pending.delete(msg.id)
      if (msg.type === 'result') {
        handler.resolve(msg.rows)
      } else {
        handler.reject(new Error(msg.error))
      }
    })
    this.worker.postMessage({ type: 'init' })
  }

  async query<T = unknown>(sql: string, params?: unknown[]): Promise<T[]> {
    await this.ready
    const id = crypto.randomUUID()
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (rows: unknown[]) => void, reject })
      this.worker.postMessage({ type: 'query', id, sql, params })
    })
  }

  async exec(sql: string): Promise<void> {
    await this.ready
    const id = crypto.randomUUID()
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: () => resolve(), reject })
      this.worker.postMessage({ type: 'exec', id, sql })
    })
  }
}

export const db = new DBStore(new WorkerTransport())
