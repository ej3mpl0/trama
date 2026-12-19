import type { DataFile } from '../lib/ranges'
import { engine } from '../lib/assets'
import { uid, type Result } from '../model'
import type { Cmd, Reply, Job, Output } from './messages'

type Handlers = { stage?: (v: string) => void; begin?: () => void; preview?: (r: Result) => void }
type Waiting = {
  id: string
  key: string
  job: Job
  resolve: (o: Output) => void
  reject: (e: Error) => void
  handlers: Handlers
}
export function cancelled() {
  return new DOMException('Query canceled.', 'AbortError')
}
export const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError'
export function message(e: unknown) {
  return e instanceof Error ? e.message : String(e)
}

// A single resident worker keeps the metadata cache hot, bounds total memory
// and avoids racing two full scans of one file. Jobs carry unique tokens.
// Termination is the cancellation primitive even for a stuck synchronous WASM call.
export class LocalDB {
  private worker?: Worker
  private pending: Waiting[] = []
  private current?: Waiting
  private timer?: ReturnType<typeof setTimeout>
  private loading = false
  private closed = false
  constructor(readonly file: DataFile) {}
  request(key: string, job: Job, handlers: Handlers = {}): Promise<Output> {
    if (this.closed) return Promise.reject(cancelled())
    this.cancel(key)
    return new Promise((resolve, reject) => {
      this.pending.push({ key, id: uid(), job, handlers, resolve, reject })
      void this.pump()
    })
  }
  cancel(key: string) {
    this.pending = this.pending.filter((item) => {
      if (item.key !== key) return true
      item.reject(cancelled())
      return false
    })
    if (this.current?.key === key) this.fail(cancelled(), true)
  }
  reset() {
    this.pending.splice(0).forEach((x) => x.reject(cancelled()))
    this.fail(cancelled(), true)
  }
  close() {
    this.closed = true
    this.reset()
  }
  private halt() {
    clearTimeout(this.timer)
    this.worker?.terminate()
    this.worker = undefined
  }
  private fail(e: Error, stop = false) {
    if (stop) this.halt()
    clearTimeout(this.timer)
    this.current?.reject(e)
    this.current = undefined
    void this.pump()
  }
  private start() {
    const item = this.current
    if (!item || !this.worker) return
    item.handlers.begin?.()
    clearTimeout(this.timer)
    const seconds =
      item.job.kind === 'run' || item.job.kind === 'describe'
        ? item.job.card.settings.seconds
        : item.job.kind === 'stats'
          ? 300
          : 60
    this.timer = setTimeout(() => {
      if (this.current === item)
        this.fail(
          new Error(
            'Time limit reached after ' + seconds + ' s. Increase the time limit or reduce the scope.',
          ),
          true,
        )
    }, seconds * 1000)
    this.worker.postMessage({ type: 'task', id: item.id, job: item.job } satisfies Cmd)
  }
  private response(reply: Reply) {
    if (reply.type === 'ready') {
      this.start()
      return
    }
    const item = this.current
    if (!item || (reply.id && reply.id !== item.id)) return
    switch (reply.type) {
      case 'failed':
        this.fail(
          new Error(reply.message),
          !reply.id || /memoria insuficiente|internal error|fatal error|invalidated/i.test(reply.message),
        )
        break
      case 'stage':
        item.handlers.stage?.(reply.stage)
        break
      case 'preview':
        item.handlers.preview?.(reply.result)
        break
      case 'done':
        clearTimeout(this.timer)
        this.current = undefined
        item.resolve(reply.value)
        void this.pump()
    }
  }
  private async pump() {
    if (this.current || this.loading || this.closed || !this.pending.length) return
    if (this.worker) {
      this.current = this.pending.shift()
      this.start()
      return
    }
    this.loading = true
    try {
      const { url, modules } = await engine()
      if (this.closed || !this.pending.length) return
      this.current = this.pending.shift()
      const w = (this.worker = new Worker(url, { name: 'Trama · DuckDB' }))
      w.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (this.worker === w) this.response(data)
      }
      w.onerror = (e) => {
        if (this.worker === w)
          this.fail(
            new Error(e.message || 'Could not start the local engine. Check WebAssembly support.'),
            true,
          )
      }
      w.onmessageerror = () => {
        if (this.worker === w) this.fail(new Error('Could not read DuckDB’s response.'), true)
      }
      this.timer = setTimeout(() => {
        if (this.worker === w) this.fail(new Error('DuckDB failed to start. Reconnect the file.'), true)
      }, 60000)
      w.postMessage({ type: 'init', modules, file: this.file } satisfies Cmd)
    } catch (e) {
      this.pending.splice(0).forEach((x) => x.reject(e as Error))
      this.fail(e as Error, true)
    } finally {
      this.loading = false
    }
  }
}
