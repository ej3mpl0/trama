"""Generate three deterministic synthetic Parquet datasets."""

from decimal import Decimal as D
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[1] / "public" / "examples"
ROOT.mkdir(exist_ok=True, parents=True)
rng = np.random.default_rng(742)


def money(arr, precision=9):
    return pa.array(
        (D(int(n)).scaleb(-2) if n is not None else None for n in arr),
        type=pa.decimal128(precision, 2),
    )


def save(name, cols, sort=None):
    t = pa.table(cols)
    if sort:
        t = t.sort_by([(sort, "ascending")])
    p = ROOT / (name + ".parquet")
    pq.write_table(
        t,
        p,
        compression="ZSTD",
        compression_level=7,
        row_group_size=65000,
        use_dictionary=True,
        version="2.6",
        write_statistics=True,
    )
    print(f"{p.name}: {t.num_rows:,} × {t.num_columns}, {p.stat().st_size:,} bytes")


# Synthetic pickup distributions, with local clock times and no time zone.
n = 284_760
zones = ["Midtown", "Chelsea", "SoHo", "Harlem", "Tribeca", "Astoria", "JFK"]
z = rng.choice(7, size=n, p=[0.246, 0.205, 0.176, 0.139, 0.107, 0.081, 0.046])
curves = np.array(
    [
        [
            27,
            19,
            15,
            10,
            9,
            14,
            29,
            48,
            71,
            76,
            65,
            59,
            61,
            56,
            59,
            68,
            82,
            99,
            109,
            91,
            76,
            64,
            62,
            48,
        ],
        [
            40,
            35,
            24,
            15,
            12,
            13,
            20,
            32,
            42,
            50,
            51,
            58,
            64,
            68,
            65,
            66,
            70,
            76,
            73,
            70,
            68,
            71,
            68,
            51,
        ],
        [
            31,
            23,
            16,
            12,
            11,
            9,
            12,
            23,
            35,
            46,
            52,
            60,
            63,
            61,
            65,
            73,
            66,
            62,
            60,
            67,
            71,
            77,
            60,
            46,
        ],
    ]
)
hour = np.zeros(n, dtype="int32")
for idx in range(7):
    prob = curves[idx % 3]
    hour[z == idx] = rng.choice(24, size=(z == idx).sum(), p=prob / prob.sum())
days = rng.integers(0, 31, n)
minutes = hour * 60 + rng.integers(0, 60, n)
t = np.datetime64("2025-05-01T00:00:00.000000") + (days * 1440 + minutes).astype("timedelta64[m]")
ix = np.argsort(t)
km = (rng.gamma(2.4, 1.7, n) + 0.32 + (z == 6) * 21 + z * 0.38).round(2)
fare = np.round(370 + km * 235 + rng.uniform(40, 270, n) + (hour >= 20) * 170 + (hour == 18) * 85)
payment = rng.choice(["Card", "Cash", "App", "Other"], size=n, p=[0.63, 0.215, 0.135, 0.02])
tip = np.round(
    fare * rng.choice([0, 0.1, 0.15, 0.18, 0.2, 0.25], n, p=[0.13, 0.12, 0.18, 0.15, 0.32, 0.1])
).astype("object")
tip[payment == "Cash"] = None
save(
    "taxis_nyc",
    {
        "trip_id": np.arange(1000001, 1000001 + n, dtype="int64"),
        "pickup": t[ix],
        "zone": np.take(zones, z[ix]),
        "destination": rng.choice(zones + ["Brooklyn", "Queens", "Bronx", "LaGuardia"], n),
        "passengers": pa.array(
            rng.choice([1, 2, 3, 4, 5], n, p=[0.64, 0.21, 0.08, 0.04, 0.03]),
            mask=rng.random(n) < 0.007,
            type=pa.int16(),
        ),
        "distance_km": km[ix].astype("float32"),
        "fare": money(fare[ix]),
        "tip": money(tip[ix]),
        "payment": payment[ix],
    },
)
n = 28_912
month = rng.choice(12, n, p=np.array([61, 68, 84, 74, 86, 94, 82, 65, 91, 98, 121, 143]) / 1067)
date = (np.datetime64("2025-01", "M") + month.astype("timedelta64[M]")).astype(
    "datetime64[D]"
) + rng.integers(0, 28, n)
category = rng.choice(
    ["Technology", "Home", "Books", "Sports", "Beauty", "Fashion"],
    p=[0.24, 0.19, 0.10, 0.18, 0.12, 0.17],
    size=n,
)
units = rng.integers(1, 5, n, dtype="int32")
price = rng.integers(950, 6200, n) + np.select(
    [category == "Technology", category == "Home", category == "Sports"], [8100, 3700, 2200], 0
)
amount = price * units
save(
    "sales",
    {
        "date": pa.array(date, type=pa.date32()),
        "region": rng.choice(["North", "Central", "East", "South", "West"], n),
        "category": category,
        "channel": rng.choice(["Web", "Store", "App"], n),
        "units": units,
        "amount": money(amount),
        "returned": pa.array(rng.random(n) < 0.056, mask=rng.random(n) < 0.01),
    },
    "date",
)
# Twenty sensors sampled in parallel, with some missing readings.
n = 1_000_000
i = np.arange(n)
k = i % 20
t = np.datetime64("2025-01-01T00:00:00.000000") + (i // 20).astype("timedelta64[m]")
phase = (i // 20 % 1440) / 1440 * 2 * np.pi
temp = (
    18.1
    + k * 0.3
    - 6.2 * np.cos(phase - 0.67)
    + rng.normal(0, 0.52, n)
    + 2 * np.sin(i // 20 / 1440 * 0.36)
)
save(
    "sensors",
    {
        "recorded_at": pa.array(t, type=pa.timestamp("us", tz="UTC")),
        "sensor": np.take([f"S-{k + 1:02d}" for k in range(20)], k),
        "sector": np.take(["North", "West", "Central", "South", "East"], k // 4),
        "temperature": pa.array(np.round(temp, 1).astype("float32"), mask=rng.random(n) < 0.027),
        "humidity": np.round(67.2 + 9 * np.cos(phase) - k * 0.45 + rng.normal(0, 1.5, n), 1).astype(
            "float32"
        ),
        "alert": temp > 30,
    },
)
