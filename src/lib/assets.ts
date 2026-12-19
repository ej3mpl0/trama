import type { Example } from '../model'

export const offlineDownload = import.meta.env.DEV
  ? 'https://trama-sql.vercel.app/downloads/Trama-offline.zip'
  : './downloads/Trama-offline.zip'

export function portable() {
  return Boolean(document.getElementById('asset-engine/query.js'))
}

async function resource(path: string): Promise<Response> {
  const el = document.getElementById('asset-' + path)
  if (el) {
    const enc = el.textContent ?? ''
    const base64 = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array<ArrayBuffer> })
      .fromBase64
    let bytes: Uint8Array<ArrayBuffer>
    if (base64) bytes = base64(enc)
    else {
      const str = atob(enc)
      bytes = new Uint8Array(str.length)
      for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i)
    }
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')), {
      headers: { 'Content-Type': path.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' },
    })
  }
  if (portable()) throw new Error('Missing ' + path + ' in this copy. Download the app again.')
  const response = await fetch('./' + path, { credentials: 'same-origin' })
  if (!response.ok)
    throw new Error('Could not load ' + path + ' (' + response.status + '). Try reloading the app.')
  return response
}
export function examplePath(key: Example) {
  return 'examples/' + key + '.parquet'
}
export async function exampleFile(key: Example) {
  const name = key + '.parquet'
  const blob = await (await resource(examplePath(key))).blob()
  return new File([blob], name, {
    lastModified: Date.UTC(2025, 11, 31, 0, 0, 0),
    type: 'application/vnd.apache.parquet',
  })
}

export async function hashWorker() {
  const js = await (await resource('engine/fingerprint.js')).blob()
  const url = URL.createObjectURL(new Blob([js], { type: 'text/javascript' }))
  try {
    return new Worker(url, { name: 'Trama · SHA-256' })
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function compile() {
  const [module, extensions, js] = await Promise.all([
    resource('engine/duckdb.wasm').then(async (r) =>
      r.headers.get('content-type')?.startsWith('application/wasm')
        ? WebAssembly.compileStreaming(r)
        : WebAssembly.compile(await r.arrayBuffer()),
    ),
    Promise.all(
      ['json', 'parquet', 'icu'].map(
        async (name) => [name, await (await resource('engine/' + name + '.wasm')).arrayBuffer()] as const,
      ),
    ),
    resource('engine/query.js').then((r) => r.blob()),
  ])
  return {
    url: URL.createObjectURL(new Blob([js], { type: 'text/javascript' })),
    modules: { module, extensions: Object.fromEntries(extensions) },
  }
}
let compiled: ReturnType<typeof compile> | undefined
export function engine() {
  return (compiled ??= compile().catch((e) => {
    compiled = undefined
    throw e
  }))
}
export function download(data: Blob, name: string) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(data)
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

export async function downloadLicenses() {
  const contents = await (await resource('engine/licenses.txt')).text()
  download(new Blob([contents], { type: 'text/plain;charset=utf-8' }), 'Trama-LICENSES.txt')
}
