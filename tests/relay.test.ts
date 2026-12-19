import { describe, expect, test } from 'vitest'
import { parseRead, relay } from '../scripts/clickhouse.mjs'
import { bytes } from '../src/lib/format'
import { checkBatch, checkIdentity, changed } from '../src/lib/ranges'

const origin = 'https://trama.test/api/clickhouse?file='
const file = 'hits_compatible/hits.parquet'
const parse = (query: string, range?: string) =>
  parseRead(new URL(origin + file + query), new Headers(range ? { range } : {}))

describe('ClickHouse relay', () => {
  test('accepts a sorted batch above the 32-bit boundary', () => {
    expect(parse('&batch=0-3,14779976442-14779976445')).toMatchObject({
      path: file,
      spans: [
        { start: 0, end: 3 },
        { start: 14779976442, end: 14779976445 },
      ],
    })
  })
  test('bounds batch size, count, order and overlap', () => {
    for (const spec of [
      '0-1',
      '1-2,2-3',
      '5-7,1-2',
      '0-2,2-1',
      '0-1,2-1048576',
      '0-1,4-9007199254740993',
      Array.from({ length: 17 }, (_, i) => i + '-' + i).join(','),
    ]) {
      expect(parse('&batch=' + spec), spec).toBe(416)
    }
    expect(parse('&batch=0-1,2-1048575')).toMatchObject({ path: file })
    expect(parse('&batch=0-1,2-3', 'bytes=0-1')).toBe(416)
    expect(parse('&batch=0-1,2-3&r=0-1')).toBe(400)
  })
  test('accepts a single range up to 4 MiB and checks the optional header', () => {
    expect(parse('&r=0-4194303', 'bytes=0-4194303')).toMatchObject({ path: file })
    expect(parse('&r=0-4194304')).toBe(416)
    expect(parse('&r=0-4194303', 'bytes=0-1')).toBe(416)
    expect(parse('&r=0-1,2-3')).toBe(416)
    expect(parse('&r=0-1&file=' + file)).toBe(400)
    expect(parse('&url=https://example.com')).toBe(400)
  })
  test('rejects invalid requests without fetching anything', async () => {
    for (const path of [
      '//example.org/file.parquet',
      '../file.parquet',
      '%2e%2e%2ffile.parquet',
      'https://example.com/file.parquet',
      'file.txt',
      'foo%3Fkey.parquet',
    ]) {
      const response = await relay(new Request(origin + path + '&r=0-3'))
      expect(response.status, path).toBe(404)
    }
    const url = origin + file + '&r=0-3'
    expect((await relay(new Request(url, { method: 'POST' }))).status).toBe(405)
    expect((await relay(new Request(url, { headers: { 'Sec-Fetch-Site': 'cross-site' } }))).status).toBe(403)
  })
  test('refuses mismatched version metadata', () => {
    const file = { size: 200, tag: 'v1', lastModified: 0 }
    expect(() => checkIdentity(() => null, file, 200)).toThrow(changed)
    expect(() => checkIdentity((n) => (n === 'etag' ? 'v1' : null), file, 201)).toThrow(changed)
    expect(() => checkIdentity((n) => (n === 'etag' ? 'v1' : null), file, 200)).not.toThrow()
  })
  test('preserves the source version through CDN compression of a batch', () => {
    const date = 'Sat, 25 Jun 2022 22:22:22 GMT'
    const file = { size: 200, tag: '"source-v1"', lastModified: Date.parse(date) }
    const ranges = '0-3,196-199'
    const headers = new Headers({
      'content-encoding': 'br',
      etag: 'W/"source-v1"',
      'x-trama-size': '200',
      'x-trama-ranges': ranges,
      'x-trama-source-etag': file.tag,
      'x-trama-source-last-modified': date,
    })
    const check = () => checkBatch((n) => headers.get(n), file, ranges)
    expect(check).not.toThrow()
    headers.set('etag', file.tag)
    headers.set('x-trama-source-etag', '"source-v2"')
    expect(check).toThrow(changed)
    headers.delete('x-trama-source-etag')
    expect(check).toThrow(changed)
    headers.set('x-trama-source-etag', file.tag)
    headers.delete('x-trama-source-last-modified')
    expect(check).toThrow(changed)
    headers.set('x-trama-source-last-modified', date)
    headers.set('x-trama-ranges', '0-1,2-3')
    expect(check).toThrow('Unexpected Parquet ranges.')
  })
  test('shows file and transfer sizes in decimal units', () => {
    expect(bytes(14779976446)).toBe('14.78 GB')
    expect(bytes(4240992)).toBe('4.24 MB')
    expect(bytes(0)).toBe('0 B')
  })
})
