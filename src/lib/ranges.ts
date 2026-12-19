// The descriptor is ephemeral. It never becomes part of a saved project.
export type Span = { at: number; bytes: Uint8Array<ArrayBuffer> }
export type Identity = { size: number; lastModified: number; tag: string }
export type RangedFile = Identity & {
  kind: 'ranges'
  name: string
  endpoint: string
  relay?: boolean
  seed: Span[]
}
export type DataFile = File | RangedFile
export function ranged(file: DataFile): file is RangedFile {
  return 'kind' in file && file.kind === 'ranges'
}
export const MiB = 1024 * 1024
export const probeSize = 64 * 1024
export const maxSpan = 4 * MiB
export const maxWhole = 16 * MiB
export const hitsUrl = 'https://datasets.clickhouse.com/hits_compatible/hits.parquet'
export const missingRange =
  'This server cannot read large files in sections. Use a URL with byte range support or open the file locally.'
export const changed = 'The remote Parquet file has changed. Reconnect to load the new version.'
export const networkError =
  'Could not read this URL. Check that it points to the file and that the server permits browser access (CORS).'

export function statusError(status: number) {
  switch (status) {
    case 401:
    case 403:
      return 'This link needs permission or has expired. Use a public URL or a valid signed link.'
    case 404:
      return 'File not found (404). Check the Parquet URL.'
    case 409:
      return changed
    case 416:
      return 'The server rejected the requested range. Check that the file is available and contains data.'
    case 429:
      return 'The server is limiting requests. Try again in a moment.'
    case 200:
      return missingRange
    case 0:
      return networkError
    default:
      return 'The Parquet server returned HTTP ' + status + '. Try again.'
  }
}

export function linkText(input: string) {
  const clean = input.trim()
  const md = /^\[[^\r\n]*\]\(\s*<?(https?:\/\/\S+?)>?\s*\)$/i.exec(clean)
  return md?.[1] ?? clean.replace(/^<(https?:\/\/\S+)>$/i, '$1')
}
export function parseLink(input: string, appOrigin: string) {
  const text = linkText(input)
  if (!text || text.length > 16384 || !/^https?:\/\//i.test(text) || /[\u0000-\u001f\\]/.test(text))
    throw new Error('Paste a direct HTTPS link to a Parquet file.')
  let url
  try {
    url = new URL(text)
  } catch {
    throw new Error('Check the Parquet URL. Enter a valid HTTPS link.')
  }
  if (url.username || url.password) throw new Error('Use a URL without a username or password.')
  if (url.origin !== appOrigin && url.protocol !== 'https:')
    throw new Error('The URL must begin with https://.')
  url.hash = ''
  return url
}
export function bridgePath(url: URL) {
  if (
    url.origin === 'https://datasets.clickhouse.com' &&
    !url.search &&
    url.pathname.length <= 513 &&
    /^\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.parquet$/i.test(url.pathname)
  )
    return '/api/clickhouse?file=' + url.pathname.slice(1)
}
// Preserve the exact byte interval through hosts that strip Range headers.
// The duplicate is confined to our public ClickHouse bridge. In particular
// signed links to other providers must remain byte-for-byte unchanged.
export function spanUrl(endpoint: string, from: number, to: number) {
  return endpoint.startsWith(globalThis.location.origin + '/api/clickhouse?file=')
    ? endpoint + '&r=' + from + '-' + to
    : endpoint
}
export function projectLink(url: URL, app: string) {
  if (url.search) return undefined
  const destination = new URL(app)
  if (!/^https?:$/.test(destination.protocol)) return undefined
  destination.search = ''
  destination.hash = ''
  if (url.href === hitsUrl) destination.search = '?example=hits'
  else destination.hash = 'parquet=' + encodeURIComponent(url.href)
  return destination.href
}
export function sourceName(url: URL) {
  try {
    const name = decodeURIComponent(url.pathname.split('/').pop() || '').normalize('NFC')
    if (
      /\.(parquet|parq|pq)$/i.test(name) &&
      !/[\u0000-\u001f/\\\u202a-\u202e\u2066-\u2069]/.test(name) &&
      name.length <= 160
    )
      return name
  } catch {
    /* An opaque path need not be human-readable. */
  }
  return 'data.parquet'
}
export type Header = (name: string) => string | null
export function identity(header: Header, size: number): Identity {
  const modified = Date.parse(header('last-modified') || '')
  return {
    size,
    tag: header('etag') ?? '',
    lastModified: Number.isFinite(modified) && modified > 0 ? modified : 0,
  }
}
export function contentRange(header: Header) {
  const value = header('content-range')
  if (value === null) return
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(value.trim())
  if (!match || !Number.isSafeInteger(Number(match[3])))
    throw new Error('The server returned an invalid byte range.')
  return { from: Number(match[1]), to: Number(match[2]), size: Number(match[3]) }
}
export function checkIdentity(header: Header, file: Identity, size: number) {
  const next = identity(header, size)
  if (
    file.size !== next.size ||
    (file.tag && file.tag !== next.tag) ||
    (file.lastModified && file.lastModified !== next.lastModified)
  )
    throw new Error(changed)
}
export function checkBatch(header: Header, file: Identity, ranges: string) {
  if (header('x-trama-ranges') !== ranges) throw new Error('Unexpected Parquet ranges.')
  checkIdentity((name) => header('x-trama-source-' + name), file, Number(header('x-trama-size')))
}
export function checkSpan(header: Header, file: Identity, from: number, to: number) {
  const range = contentRange(header)
  checkIdentity(header, file, range?.size ?? file.size)
  if (range && (range.from !== from || range.to !== to))
    throw new Error('The server returned a different byte range.')
  const len = header('content-length')
  if (len !== null && Number(len) !== to - from + 1)
    throw new Error('The server returned an incomplete chunk.')
  const enc = header('content-encoding')
  if (enc && enc !== 'identity')
    throw new Error('The server compresses byte ranges. Use a Parquet URL without HTTP compression.')
}
