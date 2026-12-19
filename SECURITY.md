# Security and privacy

Trama is a local analysis tool. A browser tab, its storage and the origin serving the app form the trust boundary.

## Reporting a problem

If GitHub offers **Report a vulnerability** on the [Security page](https://github.com/ej3mpl0/trama/security), use it for a private report. Otherwise, open a [minimal issue](https://github.com/ej3mpl0/trama/issues/new) asking the maintainer for a private contact channel. Keep sensitive details, signed URLs and customer data out of public issues. Include the release or commit, browser version and a synthetic reproduction in the private report.

## Data handling

- Local Parquet files are accessed through browser file APIs. The web app fetches its own assets and examples. No route accepts a local file upload or SQL for execution.
- Projects in IndexedDB can include source names, paths, schema, fingerprints, SQL, filter values and notes. Browsers supporting persistent file handles can also remember a local handle. File permissions are managed by the browser.
- Exported JSON excludes the file handle, raw dataset and computed result tables. Review the project before sharing, especially SQL literals, notes, identifiers and filters. CSV exports contain data. Treat spreadsheets from unfamiliar files with care.
- A remote source sees ordinary network metadata and byte ranges. Public ClickHouse Parquet requests also pass through the host serving the app. A signed URL is a bearer credential. Use short expirations and avoid sharing full URLs, screenshots or network logs containing credentials.
- The standalone HTML embeds local assets and disables network connections through its content security policy. Use it for offline analysis on a trusted device.

## Execution

The browser accepts a restricted, read-only SQL subset against the current `data` scope. The worker validates the parsed statement and uses bundled DuckDB extensions. Network reads are restricted to the selected source. Treat untrusted projects, SQL and Parquet as untrusted input. Review queries before running them, use a current browser and keep backups. Memory and time budgets reduce accidental resource use but cannot guarantee that a tab will survive every workload.

Self-hosters should use HTTPS, keep the security headers in [vercel.json](vercel.json) or [the standalone server](scripts/serve.mjs), and monitor bandwidth and request quotas for the public ClickHouse relay. Its concurrency cap is per process. Configure service-level limits appropriate for your deployment.
