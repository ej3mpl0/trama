/// <reference lib="webworker"/>
// One short-lived worker per explicit full-file fingerprint. Reads are
// incremental and interruptible by termination, independent of SQL work.
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
const worker = globalThis as unknown as DedicatedWorkerGlobalScope
worker.onmessage = ({ data: file }: MessageEvent<File>) => {
  try {
    const h = sha256.create(),
      reader = new FileReaderSync(),
      stride = 4 * 1024 * 1024
    let last = performance.now()
    for (let start = 0; start < file.size; start += stride) {
      const end = Math.min(start + stride, file.size)
      const chunk = reader.readAsArrayBuffer(file.slice(start, end))
      if (chunk.byteLength !== end - start) throw new Error('Incomplete read. Reconnect the source.')
      h.update(new Uint8Array(chunk))
      if (performance.now() - last > 80 || end === file.size) {
        last = performance.now()
        worker.postMessage({ bytes: end })
      }
    }
    worker.postMessage({ hash: bytesToHex(h.digest()) })
  } catch (e) {
    worker.postMessage({ error: e instanceof Error ? e.message : 'Could not compute the fingerprint.' })
  }
}
