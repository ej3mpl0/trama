import type { DataFile } from '../lib/ranges'
import type { QueryCard, Result, Profile, Column } from '../model'

export type Modules = { module: WebAssembly.Module; extensions: Record<string, ArrayBuffer> }
export type Job =
  | { kind: 'inspect' }
  | { kind: 'stats' }
  | { kind: 'describe'; card: QueryCard }
  | {
      kind: 'run'
      runId: string
      card: QueryCard
      page: number
      mode: 'both' | 'full' | 'preview' | 'compare'
      total?: boolean
    }

export type Cmd = { type: 'init'; modules: Modules; file: DataFile } | { type: 'task'; id: string; job: Job }
export type Output =
  | { type: 'inspect'; profile: Profile }
  | { type: 'stats'; nulls: number[]; ms: number }
  | { type: 'describe'; columns: Column[]; skip?: string }
  | { type: 'result'; result: Result; mode: 'preview' | 'full' }
export type Reply =
  | { type: 'ready' }
  | { id: string; type: 'stage'; stage: string }
  | { id: string; type: 'preview'; result: Result }
  | { id: string; type: 'done'; value: Output }
  | { id?: string; type: 'failed'; message: string; restart: boolean }
