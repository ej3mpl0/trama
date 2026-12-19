import { ranged, type DataFile } from './ranges'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { type Source, type Project, projectDef, uid } from '../model'
import { download, hashWorker } from './assets'
import { filename } from './format'
import { cancelled, isAbort } from '../engine/queue'

const DB = 'trama-duckdb-v1'
let opened: Promise<IDBDatabase> | undefined
function database() {
  if (opened) return opened
  opened = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('projects', { keyPath: 'id' })
      db.createObjectStore('meta')
      db.createObjectStore('handles')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Close other Trama tabs to upgrade local storage.'))
  })
  return opened
}
async function write(stores: string[], work: (tx: IDBTransaction) => void) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Could not save the local project.'))
    try {
      work(tx)
    } catch (e) {
      tx.abort()
      reject(e)
    }
  })
}
async function read<T>(store: string, key?: string) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const table = db.transaction(store, 'readonly').objectStore(store)
    const req = key ? table.get(key) : table.getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
export async function autosave(project: Project) {
  const safe = projectDef.parse(project)
  await write(['projects', 'meta'], (tx) => {
    tx.objectStore('projects').put(safe)
    tx.objectStore('meta').put(safe.id, 'last')
  })
}
export async function localProjects() {
  const rows = await read<unknown[]>('projects')
  const valid = rows.map((r) => projectDef.safeParse(r)).flatMap((v) => (v.success ? [v.data] : []))
  return valid.sort((a, b) => b.updated - a.updated)
}
export async function lastProject() {
  const id = await read<string | undefined>('meta', 'last')
  if (!id) return null
  const data = await read<unknown>('projects', id)
  return data ? projectDef.parse(data) : null
}
export async function deleteLocal(id: string) {
  const list = await localProjects()
  const key = list.find((p) => p.id === id)?.source?.fileKey
  await write(['projects', 'handles'], (tx) => {
    tx.objectStore('projects').delete(id)
    if (key && !list.some((p) => p.id !== id && p.source?.fileKey === key))
      tx.objectStore('handles').delete(key)
  })
}
export async function saveHandle(handle: FileSystemFileHandle) {
  const key = uid()
  await write(['handles'], (tx) => {
    tx.objectStore('handles').put(handle, key)
  })
  return key
}
type Handle = FileSystemFileHandle & {
  queryPermission: (o: { mode: 'read' }) => Promise<PermissionState>
  requestPermission: (o: { mode: 'read' }) => Promise<PermissionState>
}
export async function getHandle(key: string) {
  return read<Handle | undefined>('handles', key)
}
export async function quickHash(file: DataFile) {
  const h = sha256.create()
  if (ranged(file)) {
    for (const part of file.seed.slice(0, 3)) h.update(part.bytes)
    return bytesToHex(h.digest())
  }
  const span = 65536
  for (const start of file.size <= span * 3
    ? [0]
    : [0, Math.floor((file.size - span) / 2), file.size - span]) {
    const slice = file.size <= span * 3 ? file : file.slice(start, start + span)
    h.update(new Uint8Array(await slice.arrayBuffer()))
  }
  return bytesToHex(h.digest())
}
export async function fullHash(file: DataFile, onProgress: (n: number) => void, signal: AbortSignal) {
  if (ranged(file)) throw new Error('Open the local file to verify its full fingerprint.')
  if (signal.aborted) throw cancelled()
  if (typeof Worker !== 'undefined') {
    const worker = await hashWorker()
    let abort: () => void = () => {}
    try {
      if (signal.aborted) throw cancelled()
      return await new Promise<string>((resolve, reject) => {
        abort = () => reject(cancelled())
        signal.addEventListener('abort', abort, { once: true })
        worker.onmessage = ({ data }: MessageEvent<{ bytes?: number; hash?: string; error?: string }>) => {
          if (data.bytes !== undefined) onProgress(data.bytes)
          if (data.hash) resolve(data.hash)
          if (data.error) reject(new Error(data.error))
        }
        worker.onerror = () => reject(new Error('The browser could not compute the SHA-256 fingerprint.'))
        worker.postMessage(file)
      })
    } finally {
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
  }
  // Node and build-time verification.
  const h = sha256.create(),
    stride = 1024 * 1024 * 2
  for (let at = 0; at < file.size; at += stride) {
    if (signal.aborted) throw cancelled()
    const end = Math.min(at + stride, file.size)
    h.update(new Uint8Array(await file.slice(at, end).arrayBuffer()))
    onProgress(end)
  }
  if (signal.aborted) throw cancelled()
  return bytesToHex(h.digest())
}
export function difference(before: Source, after: Source) {
  const changes: string[] = []
  if (before.name !== after.name) changes.push('name')
  if (before.size !== after.size) changes.push('size')
  if (before.lastModified !== after.lastModified && !(before.example && after.example)) changes.push('date')
  if (before.signature !== after.signature || (before.sha256 && before.sha256 !== after.sha256))
    changes.push('fingerprint')
  if (before.count !== after.count) changes.push('rows')
  if (JSON.stringify(before.columns) !== JSON.stringify(after.columns)) changes.push('schema')
  return changes
}
export type Chosen = { file: DataFile; address?: string; handle?: FileSystemFileHandle }
type PickerWindow = Window & {
  showOpenFilePicker?: (o: unknown) => Promise<FileSystemFileHandle[]>
  showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle>
}
const browser = () => window as PickerWindow
type LocalChoice = Chosen & { file: File }
function standardFile(json: boolean): Promise<LocalChoice> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    if (json) input.accept = '.json,.trama,application/json'
    input.onchange = () => {
      const file = input.files?.[0]
      if (file) resolve({ file })
      else reject(cancelled())
    }
    input.oncancel = () => reject(cancelled())
    input.click()
  })
}
export async function pickFile(json = false): Promise<LocalChoice> {
  if (!json && browser().showOpenFilePicker && window.top === window) {
    try {
      const [handle] = await browser().showOpenFilePicker!({
        multiple: false,
        types: [
          { description: 'Parquet', accept: { 'application/octet-stream': ['.parquet', '.pq', '.parq'] } },
        ],
      })
      return { file: await handle.getFile(), handle }
    } catch (e) {
      if (isAbort(e)) throw e
    }
  }
  return standardFile(json)
}
export function portableProject(p: Project) {
  const doc = projectDef.parse(p)
  if (doc.source) delete doc.source.fileKey
  return JSON.stringify(doc, null, 2)
}
export async function exportProject(project: Project, forceDownload = false) {
  const blob = new Blob([portableProject(project)], { type: 'application/json' })
  const name = filename(project.name) + '.trama.json'
  if (browser().showSaveFilePicker && !forceDownload && window.top === window) {
    let handle: FileSystemFileHandle | undefined
    try {
      handle = await browser().showSaveFilePicker!({
        suggestedName: name,
        types: [{ description: 'Trama project', accept: { 'application/json': ['.json'] } }],
      })
    } catch (e) {
      if (isAbort(e)) throw e
    }
    if (handle) {
      if (!handle.name.toLowerCase().endsWith('.json'))
        throw new Error('Use a .json extension for the project file.')
      const writable = await handle.createWritable()
      try {
        await writable.write(blob)
        await writable.close()
        return 'Project saved.'
      } catch (e) {
        await writable.abort().catch(() => {})
        throw e
      }
    }
  }
  download(blob, name)
  return 'Project exported as JSON.'
}
export async function readProject(file: File) {
  if (file.size > 24 * 1024 * 1024)
    throw new Error(
      'This JSON file exceeds 24 MiB. Open the project file without embedding the Parquet file.',
    )
  let obj
  try {
    obj = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('Invalid JSON. Choose a .trama.json project file.')
  }
  if (obj?.format === 'trama' && obj?.version !== 1)
    throw new Error('Incompatible project version. This app supports Trama 1.')
  const res = projectDef.safeParse(obj)
  if (!res.success) throw new Error('Invalid project. Check that the .trama.json file is complete.')
  const p = res.data
  p.id = uid()
  if (p.source) delete p.source.fileKey
  return p
}
