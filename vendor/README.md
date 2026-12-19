# Bundled extension notices

Trama ships three signed WebAssembly extensions alongside the browser engine. This keeps local builds and the standalone edition independent of a runtime extension server.

| Artifact | SHA-256 |
| --- | --- |
| [icu.duckdb_extension.wasm](https://extensions.duckdb.org/v1.5.4/wasm_eh/icu.duckdb_extension.wasm) | `ecdbbb29331f72103b8eb227db5792f186b191a4f7a359db8dda9919b0a736de` |
| [json.duckdb_extension.wasm](https://extensions.duckdb.org/v1.5.4/wasm_eh/json.duckdb_extension.wasm) | `993b19f7929cc305b2529c548f2842e8e7a5b112d1c88f31c84798b51901ca16` |
| [parquet.duckdb_extension.wasm](https://extensions.duckdb.org/v1.5.4/wasm_eh/parquet.duckdb_extension.wasm) | `4845705bbd69fc9ad52878d96a505c73cae4a6c509822079cc2413e5eb437f95` |

The matching engine comes from `@duckdb/duckdb-wasm@1.33.1-dev57.0`, which contains DuckDB v1.5.4. [The build](../scripts/engine.mjs) verifies extension checksums and copies them into the generated engine folder. Keep the engine version, extension builds, checksums and worker loader in sync.

The original notices for [DuckDB](licenses/duckdb.txt), [DuckDB-Wasm](licenses/duckdb-wasm.txt), [ICU](licenses/icu.txt) and [Parquet](licenses/parquet.txt) are included here. [The notices script](../scripts/licenses.mjs) also collects the production dependency licenses, including the IBM Plex and Source Serif font licenses, from the pinned npm packages. After building, see `public/engine/licenses.txt`, the [hosted copy](https://trama-sql.vercel.app/engine/licenses.txt), or **Help and shortcuts → Local engine**.
