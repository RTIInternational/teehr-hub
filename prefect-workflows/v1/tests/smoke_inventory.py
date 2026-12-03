"""Smoke test: the series-inventory flow against a throwaway local catalog and a fake control
plane, in the v1 image.

    docker build --build-arg TEEHR_CORE_VERSION=<commit> -t teehr-prefect-v1:test prefect-workflows/v1
    docker run --rm -v "$PWD/prefect-workflows/v1/tests:/smoke:ro" teehr-prefect-v1:test \
        sh -c "pip install -q --user 'sqlalchemy>=2'; python /smoke/smoke_inventory.py"
"""

import tempfile
from datetime import UTC, datetime, timedelta

import httpx
import pyarrow as pa
from pyiceberg.catalog.sql import SqlCatalog
from teehr_core import warehouse as wh
from teehr_core.model.dataset_types import inventory_columns, series_columns, timeseries_columns

import flows.inventory as inv

tmp = tempfile.mkdtemp()
cat = SqlCatalog("t", uri=f"sqlite:///{tmp}/c.db", warehouse=f"file://{tmp}/w")
cat.create_namespace("public")


def make(name, columns, key, props, partition=None):
    schema = wh.iceberg_schema(columns, key)
    layout = wh.Layout(partition=partition, properties=props)
    return cat.create_table(
        ("public", name), schema=schema,
        partition_spec=wh.partition_spec(schema, layout.partition),
        properties=wh.table_properties(layout),
    )  # fmt: skip


cols, key = timeseries_columns([], "instant")
obs = make("usgs_inst_streamflow", cols, key,
           {"teehr.type": "timeseries", "teehr.series_table": "usgs_inst_streamflow_series"},
           partition=("value_time", "month"))  # fmt: skip
make("usgs_inst_streamflow_series", series_columns(), ["series_key"], {"teehr.type": "series"})
T0 = datetime(2026, 1, 30, tzinfo=UTC)
obs.append(wh.conform(pa.table({
    "series_key": [k for k in ("a", "b") for _ in range(72)],
    "value_time": pa.array([T0 + timedelta(hours=h) for _ in range(2) for h in range(72)],
                           pa.timestamp("us", tz="UTC")),
    "value": [1.0] * 144,
}), cols))  # fmt: skip

ensured = []


def handle(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    if request.method == "GET" and path == "/v1/projects/public/datasets":
        return httpx.Response(200, json=[
            {"name": "usgs_inst_streamflow", "kind": "timeseries"},
            {"name": "usgs_inst_streamflow_series", "kind": "series"},
        ])  # fmt: skip
    if request.method == "PUT" and path.endswith("/inventory"):
        name = path.split("/")[-2] + "_inventory"
        if not cat.table_exists(("public", name)):  # as the control plane makes it
            columns, key = inventory_columns()
            make(name, columns, key, {"teehr.type": "inventory"})
        ensured.append(name)
        return httpx.Response(200, json={"name": name, "kind": "inventory"})
    return httpx.Response(404, json={"detail": f"no {request.method} {path}"})


inv.catalog = lambda: cat
inv.control_plane = lambda: httpx.Client(base_url="http://cp", transport=httpx.MockTransport(handle))

first = inv.refresh_series_inventory()
print("FIRST", first)
assert first["usgs_inst_streamflow"]["refreshed"] and first["usgs_inst_streamflow"]["months"] == 2
rows = cat.load_table(("public", "usgs_inst_streamflow_inventory")).scan().to_arrow().to_pylist()
overall = {r["series_key"]: r["rows"] for r in rows if r["month"] is None}
assert overall == {"a": 72, "b": 72}, overall
second = inv.refresh_series_inventory()
print("SECOND", second)
assert not second["usgs_inst_streamflow"]["refreshed"]
assert ensured == ["usgs_inst_streamflow_inventory"] * 2
print("OK")
