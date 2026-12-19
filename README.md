# Trama

**A SQL canvas for Parquet.** Open a local file or paste a URL. Run a query, click a bar to ask a narrower question, and keep both results on the same canvas. [DuckDB-Wasm](https://duckdb.org/docs/stable/clients/wasm/overview) runs the SQL in your browser.

[**Open Trama**](https://trama-sql.vercel.app/) · [Watch the 36-second demo](https://trama-sql.vercel.app/demo.html) · [Try 99,997,497 rows](https://trama-sql.vercel.app/?example=hits) · [Download the offline edition](https://trama-sql.vercel.app/downloads/Trama-offline.zip)

[![Trama showing taxi trips by zone, Midtown pickups by hour, a summary table and a linked note.](docs/canvas.png)](https://trama-sql.vercel.app/)

## Quick start

**Does rush hour start at the same time in Chelsea and Midtown?** The built-in taxi example has 284,760 synthetic trips and an hourly chart for Midtown.

1. [Open Trama](https://trama-sql.vercel.app/) and choose **Examples → NYC taxis** if the taxi canvas isn't already open.
2. Click the **Chelsea** bar in **Trips by zone**. The new branch inherits the filter `zone = 'Chelsea'`.
3. Choose **Hour of pickup**, review the generated SQL, then click **Run**.
4. Click **Compare** on the new chart. Move the pointer or press the arrow keys to inspect both lines. Choose **View table → Export CSV** to get [the 24 hourly counts](docs/trips.csv).

Chelsea peaks at **17:00** with **3,677** pickups. Midtown peaks at **18:00** with **5,676**. Each point combines the same hour across all days in the file.

![Full results for Midtown and Chelsea with a shared cursor at 17:00.](docs/comparison.png)

<details>
<summary>Explore on a phone</summary>

On a narrow screen, Trama opens the taxi canvas in **Reader**. Tap **Chelsea** to start a branch. In the comparison, drag across the plot to read both counts at the same hour. At 17:00, Midtown has 1,574 more pickups than Chelsea. Tap **View table** to export the hourly counts.

<p>
  <img src="docs/mobile-reader.png" width="30%" alt="Reader stacks the zone chart above the hourly pickups." />
  <img src="docs/mobile-comparison.png" width="30%" alt="At 17:00, Midtown has 5,251 pickups and Chelsea has 3,677." />
  <img src="docs/mobile-preview.png" width="30%" alt="ClickHouse Hits preview on a narrow screen after 4.24 MB of range reads." />
</p>

</details>

## Query a Parquet URL

[Open ClickHouse Hits in Trama](https://trama-sql.vercel.app/?example=hits), or paste this direct link onto the canvas with **Ctrl+V** or **⌘V**.

```text
https://datasets.clickhouse.com/hits_compatible/hits.parquet
```

Choose **Example SQL → Run** to count hits by device. You can also open **New query** and run the SQL yourself. Each card sees its input through a view called `data`.

```sql
SELECT CASE "IsMobile"
         WHEN 1 THEN 'Mobile'
         WHEN 0 THEN 'Non-mobile'
         ELSE 'Unknown'
       END AS device,
       COUNT(*) AS hits
FROM data
GROUP BY 1
ORDER BY hits DESC;
```

The public file we tested contains **99,997,497 rows** in **105 columns** and weighs **14.78 GB**. Parquet stores column data separately, so a query that needs one column can avoid reading the other 104.

| Step | Result | Cumulative Parquet bytes received by the browser |
| --- | --- | ---: |
| [Preview](docs/hits.png) | 50 rows, 7 selected columns, schema for all 105 | 4,240,992 |
| [Count by device](docs/hits-result.png) | 89,825,073 non-mobile and 10,172,424 mobile hits | 9,284,877 |

These are measurements from a fresh session with this file, including the preview. They exclude app assets, HTTP headers and retries. File layout, selected columns and cache state affect transfer size. [How to reproduce the measurements](docs/remote-files.md)

For your own data, drop a Parquet file on the canvas or use **Open from URL**. Remote hosts need to allow browser access and support byte ranges for large files. **Copy Trama link** shares a public data source. Its recipient can start with the same file. Links with query strings stay in the current session.

## Four datasets to explore

Each starter ships with the app and can be downloaded separately. All four are synthetic. The ClickHouse example above is a separate, external dataset.

| Download | Rows | Try asking |
| --- | ---: | --- |
| [NYC taxis](https://trama-sql.vercel.app/examples/taxis_nyc.parquet) | 284,760 | How does average daily demand in Midtown change on weekends? |
| [Sales](https://trama-sql.vercel.app/examples/sales.parquet) | 28,912 | How much technology revenue has an unknown return status? |
| [Sensor network](https://trama-sql.vercel.app/examples/sensors.parquet) | 1,000,000 | Which sensor has the highest alert rate in the East? |
| [Service logs](https://trama-sql.vercel.app/examples/requests.parquet) | 34,560 | When did Billing log 120 HTTP 503s in one hour, and what happened to latency? |

Start with the [ten-query cookbook](docs/queries.sql), [follow-up queries](docs/cases.sql) or the [service incident walkthrough](docs/incident.sql). The [incident CSV](docs/incident.csv) lets you compare your output with the expected series.

## How the canvas works

- **Query.** Write one read-only `SELECT` or `WITH` statement. **Suggest SQL** uses local rules for simple questions such as “Average fare by zone”. Review the SQL before running it.
- **Scope.** Filters and input limits apply before the query. A seeded sample can give you an early result. Switch to **Full** to check the answer over the defined scope. Sample counts are raw counts.
- **Branch.** A bar or table cell tied to a source column can start a filtered query. Edit its SQL and filters independently. The link keeps track of how you got there.
- **Compare.** Two compatible line charts can share a cursor and a CSV. They need complete results, the same measure and one different equality filter. A partial chart or a sample cannot be compared.
- **Explain.** Link notes to queries. Trama flags notes whose source query has changed. **Reader** puts the canvas in one column, and **Ctrl+K** searches titles, questions, notes and filters.

### What stays on your device

Local Parquet files are read directly on your device. SQL runs in a worker. The project is saved in browser storage, which can be cleared or evicted. **Export** creates a portable `.trama.json` with SQL, filters, notes, layout, links and source metadata. It excludes Parquet rows, result tables and file permissions. Check the contents before sharing, since SQL and filters can contain sensitive values.

For remote files, the source host receives byte requests. A restricted same-origin relay reads public Parquet ranges from `datasets.clickhouse.com` because the host does not expose them to browsers via CORS. Other remote URLs go directly from your browser to their host. [Privacy and security notes](SECURITY.md)

### Practical limits

Trama works with one file per project. It uses a single query worker, a default DuckDB memory budget of 384 MB and a default remote read budget of 256 MiB per run. You can adjust limits in **Scope**. Large joins, sorts and wide scans can exceed browser memory. Start with an aggregate over a few columns. Tables show at most 500 rows per page. Charts show up to 60 bars or 500 line points.

## Run locally

Use **Node.js 24** and npm. The engine, fonts and examples are served locally. No account, API key or database server is required.

```sh
git clone https://github.com/ej3mpl0/trama.git
cd trama
npm ci
npm run dev
```

Open the address printed by Vite. To serve a production build on [localhost:3000](http://127.0.0.1:3000/), run `npm run build` followed by `npm run serve`. The Node server and Vite both include the ClickHouse relay.

### Use it offline

Unzip the [offline edition](https://trama-sql.vercel.app/downloads/Trama-offline.zip) and open `Trama.html` in a current desktop browser. It contains DuckDB, fonts, licenses and all four examples in one file. It can read local files with the network disconnected. URL imports require the web edition.

To build it yourself, run `npm run portable` and open `dist/offline/Trama.html`. See [Contributing](CONTRIBUTING.md) for tests, dataset regeneration and release packaging.

### Deploy

The repository includes [Vercel configuration](vercel.json) and a single Node function. Import the repo with the Vite preset, Node 24, `npm run build` and output directory `dist/app`. A static host can serve `dist/app` for local files and CORS-enabled links. The public ClickHouse example also needs [the relay](api/clickhouse.js).

## Inside the project

| Directory | Responsibility |
| --- | --- |
| [src/components](src/components) | React Flow canvas, CodeMirror editor, charts, reader and comparison |
| [src/engine](src/engine) | Query queue, DuckDB worker, range reads and SQL checks |
| [src/lib](src/lib) | Storage, source validation, suggestions and example projects |
| [scripts](scripts) | Engine build, local server, dataset generators and offline packaging |
| [tests](tests) | Vitest and Playwright coverage, including remote reads and media playback |

## Demo files

[Watch in your browser](https://trama-sql.vercel.app/demo.html) or [download the English media kit](https://trama-sql.vercel.app/downloads/Trama-X.zip). It includes the 36-second MP4, a short post for X, captions in WebVTT and SubRip formats, a video poster and a link preview image.

## License

Trama is released under the [MIT License](LICENSE). Dependencies, fonts and bundled DuckDB extensions retain [their own licenses](vendor/README.md). [Contributions](CONTRIBUTING.md) are welcome.
