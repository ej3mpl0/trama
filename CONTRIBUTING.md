# Contributing to Trama

Small fixes, example queries, accessibility improvements and reports with a minimal reproduction are welcome. Use synthetic data in public issues. See [SECURITY.md](SECURITY.md) for private reports.

## Get started

Use Node 24 and the committed npm lockfile. Run commands from the repository root.

```sh
npm ci
npm run dev
```

Vite serves both the app and the ClickHouse byte reader. `npm run engine` verifies the three bundled extension checksums and builds the worker, fingerprint helper and third-party notices in `public/engine/`. Development, web builds and portable builds run this step automatically. When editing worker code during a dev session, rerun `npm run engine` and refresh the browser.

## Check a change

```sh
npm run check
npm test
npm run build
npx playwright install chromium firefox
npm run e2e
TRAMA_BROWSER=firefox npm run e2e
npm run portable
npm run test:portable
```

- The browser suite starts Vite on port 4568 for the engine harness and the production server on port 4570. Set `TRAMA_URL` to point at a different running build. Set `CHROMIUM_PATH` to override Chromium discovery.
- Normal tests use bundled data and simulated range responses. Set `TRAMA_HITS=1` to include the [live ClickHouse test](docs/remote-files.md). It requires network access. The persistent file handle test is specific to Chromium.
- The portable test launches Firefox with networking disabled. It opens `dist/offline/Trama.html`, imports a file, checks SQL and project restore, branches and compares, and rejects unexpected HTTP requests.
- Use `npm run format` for TypeScript, CSS, JS and configuration. Run `git diff --check` before submitting. Include a screenshot and the viewport size when changing the UI.

## Where to make changes

- Query execution lives in `src/engine`. SQL and scope changes should cover both a small file and an empty or wide schema. Keep samples distinct from full results, and test that stale jobs cannot replace a newer result.
- `src/model.ts` validates projects. New properties need a sensible default for older projects. Exported documents must remain usable without file handles or expiring URLs.
- `src/workspace.ts` coordinates the canvas, reader, project history and cancellation. Check keyboard navigation and a narrow viewport when changing a dialog or toolbar.
- `scripts/clickhouse.mjs` is shared by Vite, the standalone Node server and Vercel. Preserve its fixed upstream, response validation, cancellation and range limits.
- `docs/cases.sql` feeds the follow-up queries inside the app. `tests/examples.spec.ts` checks the cookbook and service incident walkthrough. Keep the numbered SQL comments when editing these files.

## Regenerate datasets

The checked-in examples and fixtures work without Python. To regenerate them, use Python 3.12 and the pinned dependencies.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python scripts/examples.py
python scripts/requests.py
python scripts/fixtures.py
```

The datasets are deterministic. Fixtures include Unicode column names, unusually long strings, decimals, nested values, corruption and empty files. To generate a larger local benchmark, run `python scripts/fixtures.py --large 10000000`. Its output under `benchmarks/` is ignored by Git.

If an example, engine build or starter query changes, start `npm run dev -- --strictPort --port 4568` in one terminal and run `npm run snapshots` in another. This regenerates the first-paint results in `src/lib/snapshots.json` from the actual files and worker. Review the changes, update reference exports as needed and run the test suites again.

## Make a release

1. Run the checks above. Use `npm run release` to build the web edition, offline edition and precompressed files for the local server.
2. The build runs `scripts/archive.mjs`, verifies each ZIP entry and writes `Trama-offline.zip`, `Trama-X.zip`, `trama.en.srt` and `SHA256SUMS.txt` under `dist/app/downloads/`.
3. Extract the archive and run `npm run test:portable -- /path/to/Trama/Trama.html`. Check the movie and captions at `/demo.html`.
4. Link the downloads from the GitHub release. Check both ZIPs and the manifest in `/downloads/` as well as `trama.mp4`, `trama.webm`, `trama.vtt` and `post.txt` in `/media/`. The app uses the stable ZIP filename.

Please keep changes focused and explain the user-visible result and how you tested it in your pull request.
