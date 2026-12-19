# Remote Parquet files

Trama reads a URL in the browser. The URL must point to the file itself. A link to an HTML preview or sign-in page will fail.

## Reproduce the ClickHouse measurement

1. Run a fresh build with `npm ci` and `npm run build`. Start `npm run serve`, open a fresh browser profile at [the local app](http://127.0.0.1:3000/) and wait for the first canvas.
2. In your browser's Network panel, clear the log and filter requests by `/api/clickhouse`. Paste the [Hits URL](https://datasets.clickhouse.com/hits_compatible/hits.parquet) onto the canvas and choose **Open URL**.
3. Check **Preview**. The first page in this version of Hits shows 50 rows and 7 columns. All 105 columns are in the schema. The file has 226 row groups.
4. Choose **Example SQL → Run** and wait for **Full**. Compare the two bars against the [query in the README](../README.md#query-a-parquet-url).

| Stage | Browser requests at this stage | Additional response body bytes | Cumulative bytes |
| --- | ---: | ---: | ---: |
| Preview | 6 | 4,240,992 | 4,240,992 |
| Count by device | 15 | 5,043,885 | 9,284,877 |

This run used the 14,779,976,446-byte object at `https://datasets.clickhouse.com/hits_compatible/hits.parquet`. The figures count Parquet response bodies delivered to the browser. They exclude app code, fonts, the initial example, HTTP headers and retry overhead. A single browser request may cause several upstream range requests. The source can change. A different query or a different layout can require much more data.

To run the optional live smoke test, install the Playwright browser first and run the following from the repository root.

```sh
npx playwright install chromium
TRAMA_HITS=1 npm run e2e -- tests/remote.spec.ts --grep 'live ClickHouse'
```

The test checks the row count, device totals and transfer ceilings. The rest of the remote tests use local files or controlled HTTP responses.

## Host your own file

Use an HTTPS origin that accepts a `GET` with `Range: bytes=0-65535`. For large objects the response should be `206 Partial Content` with accurate byte positions and an uncompressed body. For example, a 128 MiB object might return the following headers.

```http
HTTP/1.1 206 Partial Content
Content-Type: application/vnd.apache.parquet
Accept-Ranges: bytes
Content-Range: bytes 0-65535/134217728
Content-Length: 65536
Access-Control-Allow-Origin: https://trama-sql.vercel.app
Access-Control-Expose-Headers: Content-Range, ETag, Last-Modified
Vary: Origin
```

Set the allowed origin to your own Trama deployment if you self-host. For public objects, your host can also allow all origins. If `Content-Range` is hidden, the browser may need permission to send a `HEAD` request to learn the file size. Expose a stable `ETag` or `Last-Modified` so Trama can detect a change between reads. Disable HTTP compression on ranged responses. Internal Parquet compression is fine.

You can check the first 64 KiB with curl. Replace the example hostname and path with your public file. Avoid putting signed URLs into shell history or bug reports.

```sh
curl -sS -D - -o /dev/null --max-filesize 65536 \
  -H 'Origin: https://trama-sql.vercel.app' \
  -H 'Range: bytes=0-65535' \
  'https://files.example.org/events.parquet'
```

### What gets read

- The initial request probes the header. If the file supports ranges and is at most 4 MiB, Trama loads it into browser memory.
- For larger sources, Trama probes the middle and tail, validates the Parquet markers and reads the footer for metadata. A footer larger than 32 MiB requires opening the file locally.
- If a host ignores the range and returns `200`, the browser accepts a complete file of at most 16 MiB. The reader caps the body even if the server omits its length.
- A dedicated worker reads ranges on demand. A 32 MiB cache holds recently used blocks in addition to the initial metadata. A run defaults to a 256 MiB transfer budget. Choose fewer columns or change the limit in **Scope**.
- A `LIMIT` after an aggregation restricts the output. It may still require a scan of all matching rows.

### The ClickHouse relay

The [relay](../scripts/clickhouse.mjs) accepts only fixed-host public Parquet paths on `datasets.clickhouse.com`. It rejects alternate hosts, redirects, unbounded requests and extra parameters. One range can be up to 4 MiB. A batch can combine 2–16 ordered, disjoint ranges up to 1 MiB in total. Version and length checks happen before the response is returned. The function forwards neither cookies nor authorization headers.

Other hosts are contacted directly by the browser. Private files should stay local, or use a short-lived URL whose origin you control. The offline edition disables network imports.

## Share a source or a project

**Copy Trama link** produces a link to a public source, without your SQL or canvas. The built-in Hits link opens directly. For other sources the address goes in a URL fragment, and the recipient confirms it before Trama requests the data. A copied link exposes the source address to anyone who can read it. Trama disables this shortcut when a URL contains a query string.

**Export** saves a project separately. A remote source may need to be reconnected on another machine. The project keeps the origin, display filename, schema and fingerprint. Read the [security notes](../SECURITY.md) before sharing.
