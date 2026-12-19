"""Rebuild the test fixtures and, with --large, a benchmark file."""

import argparse
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

parser = argparse.ArgumentParser()
parser.add_argument("--large", type=int, default=0, metavar="ROWS")
args = parser.parse_args()
project = Path(__file__).resolve().parents[1]
base = project / "tests" / "fixtures"
base.mkdir(exist_ok=True, parents=True)
sample = pa.table(
    {
        "id venta": pa.array(
            [9007199254740993, 9907199254740997, 3, 4, 5, 6, 7, 8], type=pa.int64()
        ),
        "grupo": ["A", "B", "A", "B", "C", "C", "l'Horta", None],
        'área "€/ud"': pa.array(
            [
                Decimal("123456789012345.123400"),
                None,
                Decimal("12.567890"),
                Decimal("0.000010"),
                Decimal("-7.000000"),
                None,
                Decimal(5),
                Decimal("0.000001"),
            ],
            type=pa.decimal128(24, 6),
        ),
        "uds": [1, None, 3, 4, 5, 6, 7, 8],
        "registrado": pa.array(
            [datetime(2025, 3, 8, 16, 30, 55, 123456, tzinfo=timezone.utc), None] * 4,
            type=pa.timestamp("us", tz="UTC"),
        ),
        "fecha": [date(2024, 2, 29), None] * 4,
        "activo": pa.array([False, True, None, False] * 2, type=pa.bool_()),
        "nota": [
            "NULL",
            "",
            None,
            "<etiqueta>",
            "una ; y ' dos",
            "uno\ndos",
            "=SUM(1,1)",
            "🦆",
        ],
    }
)
for name, t in [
    ("tipos", sample),
    ("vacio", sample.slice(0, 0)),
    ("distinto", sample.slice(0, 4).append_column("estado", pa.array(["activo"] * 4))),
]:
    pq.write_table(t, base / (name + ".parquet"), compression="zstd", version="2.6")
pq.write_table(
    pa.table(
        {
            "id": [1, 2, 3],
            "info": pa.array([{"nombre": "Ana", "n": 17}, None, {"nombre": "B", "n": None}]),
            "lista": pa.array([[1, 2], [], None], type=pa.list_(pa.int32())),
            "bytes": [b"\x00\xab\xef", None, b"xyz"],
            "temperatura": [float("inf"), None, 3.0],
        }
    ),
    base / "complejo.parquet",
    compression="snappy",
)
pq.write_table(
    pa.table(
        {
            "x": [1, 2, 3, 4, 5, 6],
            "y": [-4.5, 0.0, None, 2.0, -8.2, 3.6],
            "etiqueta": ["A", "A", "B", "B", "C", "C"],
        }
    ),
    base / "negativos.parquet",
)
pq.write_table(pa.table({"a": [1, 2], "A": [4, 5], "a_1": [7, 8]}), base / "duplicado.parquet")
pq.write_table(
    pa.table({f"variable {i}": list(range(12)) for i in range(300)}),
    base / "ancho.parquet",
    compression="snappy",
)
pq.write_table(
    pa.table({"AÑO": ["curso 1", "curso 2", "curso 1"], "año": ["2011", "2012", "2012"]}),
    base / "nombres.parquet",
    compression="zstd",
)
# Wide text page with a non-BMP code point at the per-cell boundary.
message = "inicio " + "a" * 32760 + "🦆 fin"
pq.write_table(
    pa.table(
        {
            "id": list(range(50)),
            **{f"mensaje {i}": [message] * 49 + [None] for i in range(7)},
        }
    ),
    base / "texto-largo.parquet",
    compression="zstd",
)
(base / "roto.parquet").write_bytes(b"PAR1\x01This is not a parquet file.\x00")
if args.large:
    import duckdb

    n = args.large
    if not 0 < n <= 100_000_000:
        raise ValueError("Choose between 1 and 100 million rows")
    out = project / "benchmarks" / ("carga-" + str(n) + ".parquet")
    out.parent.mkdir(exist_ok=True, parents=True)
    db = duckdb.connect()
    db.execute("SET threads=2")
    db.execute("SET memory_limit='1024MB'")
    output_sql = str(out).replace("'", "''")
    db.execute(f"""COPY (SELECT i AS id,
              CAST(i%100 AS INTEGER) AS sector,
              CAST((i*17)%1103 AS INTEGER) AS valor,
              TIMESTAMP '2025-01-01 00:00:00' + (i//10)*INTERVAL '1 second' AS instante,
              CASE WHEN i%19=0 THEN NULL ELSE CAST((i*25)%101 AS SMALLINT) END AS nivel,
              CASE WHEN i%11=0 THEN 'web' WHEN i%5=0 THEN 'app' ELSE 'tienda' END AS canal
              FROM range({n}) t(i)) TO '{output_sql}' (FORMAT PARQUET, ROW_GROUP_SIZE 122880, COMPRESSION ZSTD)""")
    print(out.name, out.stat().st_size)
    print(
        db.execute(
            "select count(*),sum(valor),count(*)-count(nivel) from read_parquet(?)",
            [str(out)],
        ).fetchone()
    )
