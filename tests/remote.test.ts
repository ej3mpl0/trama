import { afterEach, describe, expect, test, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import {
  type RangedFile,
  bridgePath,
  changed,
  checkSpan,
  contentRange,
  hitsUrl,
  identity,
  linkText,
  MiB,
  parseLink,
  projectLink,
  sourceName,
  maxWhole,
  missingRange,
} from '../src/lib/ranges'
import { connectUrl } from '../src/lib/remote'
import { quickHash } from '../src/lib/storage'
import { firstTable, previewSQL } from '../src/lib/firstTable'
import type { Profile } from '../src/model'

const origin = 'https://trama.example'
const url = 'https://data.example/pruebas/taxis.parquet'
const parse = (input: string) => parseLink(input, origin)
const open = (u = url) => connectUrl(u, new AbortController().signal, () => {})
const header = (params: Record<string, string>) => {
  const h = new Headers(params)
  return (key: string) => h.get(key)
}
function network(replies: Response[]) {
  vi.stubGlobal('location', new URL(origin))
  const fetcher = vi.fn(async () => {
    const r = replies.shift()
    if (!r) throw new Error('Unexpected request')
    return r
  })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
afterEach(() => vi.unstubAllGlobals())

describe('URLs and bounded reads', () => {
  test('Parse URLs, Markdown, accents, whitespace and fragments', () => {
    expect(parse(' ' + hitsUrl + ' \u00a0').href).toBe(hitsUrl)
    expect(parse('[archivo](' + hitsUrl + ')\u00a0').href).toBe(hitsUrl)
    expect(linkText('<' + hitsUrl + '>')).toBe(hitsUrl)
    expect(parse(url + '#parte').href).toBe(url)
    expect(sourceName(parse('https://data.example/a%C3%B1os%20por%20regi%C3%B3n.parquet?clave=abc'))).toBe(
      'años por región.parquet',
    )
    expect(sourceName(parse('https://data.example/con%2Fruta.parquet'))).toBe('data.parquet')
    expect(sourceName(parse('https://data.example/download?token=abc'))).toBe('data.parquet')
  })
  test('Only permit external HTTPS URLs without embedded credentials', () => {
    for (const text of [
      'javascript:x',
      'file:///c.pq',
      'data:text/plain,abc',
      'http://example.org',
      '//example.org/file',
      'https://',
      'https://user:pass@data.example/file',
      'https://example.org/a\nb',
    ])
      expect(() => parse(text)).toThrow()
    expect(parseLink('http://localhost:5000/a.parquet', 'http://localhost:5000').pathname).toBe('/a.parquet')
  })
  test('Restrict the bridge to the public host and valid paths', () => {
    expect(bridgePath(parse(hitsUrl))).toBe('/api/clickhouse?file=hits_compatible/hits.parquet')
    for (const u of [
      hitsUrl + '?clave=privada',
      hitsUrl.replace('.com/', '.com.example/'),
      hitsUrl.replace('.com/', '.com:444/'),
      hitsUrl.replace('hits.parquet', 'otro.html'),
      url,
    ])
      expect(bridgePath(parse(u))).toBeUndefined()
  })
  test('Share a source without signed parameters or app session details', () => {
    expect(projectLink(parse(hitsUrl), origin + '/?token=privado')).toBe(origin + '/?example=hits')
    expect(projectLink(parse(url), origin + '/?s=privada#inicial')).toBe(
      origin + '/#parquet=' + encodeURIComponent(url),
    )
    expect(projectLink(parse(url + '?token=privado'), origin)).toBeUndefined()
    expect(projectLink(parse(url), 'file:///Trama.html')).toBeUndefined()
  })
  test('Preserve offsets above 32 bits and reject inconsistent ranges', () => {
    const h = header({
      'content-range': 'bytes 14779976438-14779976445/14779976446',
      etag: '"tag"',
      'content-length': '8',
    })
    expect(contentRange(h)).toEqual({ from: 14779976438, to: 14779976445, size: 14779976446 })
    const meta = identity(h, 14779976446)
    checkSpan(h, meta, 14779976438, 14779976445)
    expect(() => checkSpan(h, meta, 0, 7)).toThrow(/different byte range/)
    expect(() => checkSpan(h, { ...meta, tag: 'otro' }, 14779976438, 14779976445)).toThrow(changed)
    expect(() => checkSpan(h, { ...meta, size: 123 }, 14779976438, 14779976445)).toThrow(changed)
    expect(() => contentRange(header({ 'content-range': 'bytes 0-3/*' }))).toThrow()
  })
  test('Match local and remote three-slice fingerprints', async () => {
    const bytes = new Uint8Array(5 * MiB + 3)
    const span = 65536
    const seed = [0, Math.floor((bytes.length - span) / 2), bytes.length - span].map((at, i) => {
      bytes[at] = 10 + i
      return { at, bytes: bytes.slice(at, at + span) }
    })
    const remote: RangedFile = {
      kind: 'ranges',
      seed,
      endpoint: url,
      name: 'taxis.parquet',
      size: bytes.length,
      lastModified: 0,
      tag: '',
    }
    expect(await quickHash(remote)).toBe(await quickHash(new File([bytes], remote.name)))
  })
  test('Accept small files when a server ignores range requests', async () => {
    const bytes = await readFile('tests/fixtures/tipos.parquet')
    const get = network([new Response(bytes, { status: 200 })])
    const r = await open()
    expect(r.file).toBeInstanceOf(File)
    expect(r.file.size).toBe(bytes.length)
    expect(get).toHaveBeenCalledWith(
      url,
      expect.objectContaining({
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: { Range: 'bytes=0-65535' },
      }),
    )
  })
  test('Stop before consuming an oversized response', async () => {
    const response = new Response('PAR1', { headers: { 'Content-Length': String(maxWhole + 1) } })
    const get = network([response])
    await expect(open()).rejects.toThrow(missingRange)
    expect(get).toHaveBeenCalledTimes(1)
    expect(response.bodyUsed).toBe(false)
  })
  test('Stop an oversized stream even when the reported length is incorrect', async () => {
    const stop = vi.fn()
    const block = new Uint8Array(MiB)
    const body = new ReadableStream({
      pull(c) {
        c.enqueue(block)
      },
      cancel: stop,
    })
    network([new Response(body)])
    await expect(open()).rejects.toThrow(missingRange)
    expect(stop).toHaveBeenCalledTimes(1)
  })
  test('Handle HTML, expired links and truncated responses', async () => {
    network([
      new Response('<html/>'),
      new Response('', { status: 403 }),
      new Response('PAR1', { status: 206, headers: { 'Content-Range': 'bytes 0-19/20' } }),
    ])
    await expect(open()).rejects.toThrow(/valid Parquet/)
    await expect(open()).rejects.toThrow(/expired/)
    await expect(open()).rejects.toThrow(/incomplete/i)
  })
  test('Use HEAD when CORS hides Content-Range and keep signed URLs in memory', async () => {
    const body = await readFile('tests/fixtures/tipos.parquet')
    const get = network([
      new Response(body, { status: 206 }),
      new Response(null, { headers: { 'content-length': String(body.length) } }),
    ])
    const signed = url + '?x=1&token=A%2Fb%3D'
    const result = await open(signed)
    expect(result.file.name).toBe('taxis.parquet')
    expect(result.address).toBe(signed)
    expect(get).toHaveBeenNthCalledWith(
      2,
      signed,
      expect.objectContaining({ method: 'HEAD', credentials: 'omit' }),
    )
  })
  test('Early cancellation prevents the initial request', async () => {
    const get = network([])
    const c = new AbortController()
    c.abort()
    await expect(connectUrl(url, c.signal, () => {})).rejects.toMatchObject({ name: 'AbortError' })
    expect(get).not.toHaveBeenCalled()
  })
})
describe('First table projections', () => {
  const col = { name: 'los "años"', type: 'INTEGER' }
  const profile: Profile = {
    columns: [col, { name: 'texto', type: 'VARCHAR' }],
    projection: [col],
    count: 10000,
    engine: 'v1',
    elapsed: 2,
    pageMs: 1,
    received: 16,
    warnings: [],
    rows: [['2009']],
    nulls: [0, undefined],
  }
  test('Keep the projection consistent across the card, SQL and table', () => {
    const { card, run } = firstTable(profile)
    expect(card.sql).toEqual('SELECT "los ""años"""\nFROM data')
    expect(card.settings.sample.enabled).toBe(false)
    expect(card.settings.network).toBe(256)
    expect(run.final?.outputCount).toBe(10000)
    expect(run.final?.grid.columns).toEqual([{ ...col, origin: col.name }])
    expect(run.final?.grid.rows).toEqual([['2009']])
  })
  test('Start with a row count if every column chunk is too large', () => {
    const p = { ...profile, projection: [], rows: [] }
    expect(previewSQL(p)).toEqual('SELECT COUNT(*) AS rows\nFROM data')
    const { run } = firstTable(p)
    expect(run.final?.outputCount).toBe(1)
    expect(run.final?.grid.rows).toEqual([['10000']])
    expect(run.final?.grid.more).toBe(false)
  })
})
