"""Reproduce Trama's synthetic request log with Python 3.12 and PyArrow 22."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import random

import pyarrow as pa
import pyarrow.parquet as pq

START = datetime(2025, 11, 18, tzinfo=timezone.utc)
SERVICES = ("Billing", "Catalog", "Accounts", "Shipping")
FILE = Path(__file__).resolve().parents[1] / "public" / "examples" / "requests.parquet"


def generate():
    rng = random.Random(18011)
    rows = []
    for hour in range(24):
        for index, service in enumerate(SERVICES):
            # Each service has six requests per minute, so time slots can be compared.
            base = 1 + ((hour * 7 + index * 3) % 5)
            errors = set(rng.sample(range(360), base))
            if hour == 0 and service == "Billing":
                # The first row contains a 503 that can start a branch.
                errors = {0}
            if hour == 14 and service == "Billing":
                # Four of six requests per minute return 503 from 14:10 through 14:39.
                errors = {i for i in range(60, 240) if i % 6 < 4}
            for step in range(360):
                recorded_at = START + timedelta(hours=hour, seconds=step * 10 + index)
                status = 503 if step in errors else (404 if rng.randrange(100) < 2 else 200)
                latency = rng.randint(36, 149) + index * 5
                if status == 503:
                    latency += rng.randint(900, 1600)
                rows.append((recorded_at, service, status, latency))

    rows.sort()
    columns = list(zip(*rows))
    table = pa.table({
        "service": pa.array(columns[1], type=pa.string()),
        "http_status": pa.array(columns[2], type=pa.int16()),
        "recorded_at": pa.array(columns[0], type=pa.timestamp("us", tz="UTC")),
        "latency_ms": pa.array(columns[3], type=pa.int32()),
    })
    assert table.num_rows == 34_560
    FILE.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(table, FILE, version="2.6", compression="zstd",
                   compression_level=7, row_group_size=8640, write_statistics=True)
    print(f"{FILE.name} · {table.num_rows} rows · {FILE.stat().st_size} bytes")


if __name__ == "__main__":
    generate()
