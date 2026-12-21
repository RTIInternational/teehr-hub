"""Smoke test: the table maintenance flow (no Spark) against a throwaway local catalog, in the v1 image.

    docker build --build-arg TEEHR_CORE_VERSION=<commit> -t teehr-prefect-v1:test prefect-workflows/v1
    docker run --rm -v "$PWD/prefect-workflows/v1/tests:/smoke:ro" teehr-prefect-v1:test \
        sh -c "pip install -q --user 'sqlalchemy>=2'; python /smoke/smoke_maintenance.py"
"""

import os
import tempfile
from datetime import UTC, datetime, timedelta

import pyarrow as pa
from pyiceberg.catalog.sql import SqlCatalog
from teehr_core import warehouse as wh
from teehr_core.model.dataset_types import timeseries_columns

import flows.maintenance as m

tmp = tempfile.mkdtemp()
cat = SqlCatalog("t", uri=f"sqlite:///{tmp}/c.db", warehouse=f"file://{tmp}/w")
cat.create_namespace("public")
cols, key = timeseries_columns([], "instant")
schema = wh.iceberg_schema(cols, key)
layout = wh.Layout(partition=("value_time", "month"), sort=("series_key", "value_time"))
flow = cat.create_table(("public", "flow"), schema=schema,
                        partition_spec=wh.partition_spec(schema, layout.partition),
                        sort_order=wh.sort_order(schema, layout.sort),
                        properties=wh.table_properties(layout))
T0 = datetime(2026, 1, 1, tzinfo=UTC)
for day in range(3):  # three small, unsorted appends to January
    items = [(k, T0 + timedelta(days=day, hours=h)) for h in range(24) for k in ("c", "a", "b")]
    flow.append(wh.conform(pa.table({
        "series_key": [k for k, _ in items],
        "value_time": pa.array([t for _, t in items], pa.timestamp("us", "UTC")),
        "value": [1.0] * len(items)}), cols))
m.catalog = lambda: cat

stray = f"{flow.metadata.location.removeprefix('file://')}/data/stray.parquet"
with open(stray, "wb") as f:
    f.write(b"leftover")
old = (datetime.now(UTC) - timedelta(days=5)).timestamp()
os.utime(stray, (old, old))

out = m.maintain_tables()
print("RESULT", out)
done = out["flow"]
assert done["rewritten"] == ["value_time_month=2026-01"], done
assert done["orphans"] == 1 and os.path.exists(stray), done  # listed, not deleted
data = cat.load_table(("public", "flow")).scan().to_arrow()
keys = list(zip(data["series_key"].to_pylist(), data["value_time"].to_pylist(), strict=True))
assert len(keys) == 216 and keys == sorted(keys), len(keys)

again = m.maintain_tables(delete_orphans=True)["flow"]
assert again["rewritten"] == [], again  # its own rewrite: not again
assert again["orphans_deleted"] == 1 and not os.path.exists(stray), again
assert cat.load_table(("public", "flow")).scan().to_arrow().num_rows == 216
print("OK")
