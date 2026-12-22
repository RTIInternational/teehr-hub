"""Smoke test: the GEOGLOWS ingest flow against a throwaway local catalog and a fake S3, in the v1 image.

    docker build --build-arg TEEHR_CORE_VERSION=<commit> -t teehr-prefect-v1:test prefect-workflows/v1
    docker run --rm -v "$PWD/prefect-workflows/v1/tests:/smoke:ro" teehr-prefect-v1:test \
        sh -c "pip install -q --user 'sqlalchemy>=2'; python /smoke/smoke_ingest_geoglows.py"
"""

import json
import tempfile
import urllib.error
from datetime import UTC, datetime, timedelta

import numcodecs
import numpy as np
import pyarrow as pa
from pyiceberg.catalog.sql import SqlCatalog
from teehr_core import warehouse as wh
from teehr_core.fetch import geoglows
from teehr_core.model.dataset_types import layer_columns, series_columns, timeseries_columns

import flows.ingest_geoglows as ingest

tmp = tempfile.mkdtemp()
cat = SqlCatalog("t", uri=f"sqlite:///{tmp}/c.db", warehouse=f"file://{tmp}/w")
cat.create_namespace("public")


def make(name, columns, key, props):
    schema = wh.iceberg_schema(columns, key)
    return cat.create_table(("public", name), schema=schema,
                            properties=wh.table_properties(wh.Layout(properties=props)))


def append(table, columns):
    """Rows from ``columns``; the table's other columns null."""
    schema = table.schema().as_arrow()
    n = len(next(iter(columns.values())))
    table.append(pa.table({f.name: columns.get(f.name, [None] * n) for f in schema},
                          schema=schema))


# Two active gages (and an inactive one), their crosswalk to GEOGLOWS rivers, and the dataset.
attrs = [{"name": n, "type": "boolean", "required": False, "doc": None}
         for n in ("is_active", "has_inst_discharge")]
gages = make("usgs_gages", layer_columns(attrs), ["location_key"], {"teehr.type": "layer"})
point = bytes.fromhex("0101000000000000000000f03f000000000000f03f")
append(gages, {"location_key": ["usgs-01", "usgs-02", "usgs-03"], "geometry": [point] * 3,
               **{c: [1.0] * 3 for c in ("bbox_xmin", "bbox_ymin", "bbox_xmax", "bbox_ymax")},
               "is_active": [True, True, False], "has_inst_discharge": [True, True, True]})
bare, key = timeseries_columns([], "instant")
make("usgs_inst_streamflow", bare, key, {"teehr.type": "timeseries", "teehr.unit": "m3/s",
                                         "teehr.location_layer": "usgs_gages"})
make("usgs_geoglows_v2", [{"name": n, "type": "string", "required": True, "doc": None}
                          for n in ("left_key", "right_key")], [], {"teehr.type": "crosswalk"})
append(cat.load_table(("public", "usgs_geoglows_v2")), {
    "left_key": ["usgs-01", "usgs-02", "usgs-03"], "right_key": ["710000001", "710000004",
                                                                "710000005"]})
make("geoglows_v2_high_res_series", series_columns(), ["series_key"], {"teehr.type": "series"})
cols, key = timeseries_columns(["reference_time"], "instant")
make("geoglows_v2_high_res", cols, key, {"teehr.type": "timeseries", "teehr.unit": "m3/s",
                                         "teehr.series_table": "geoglows_v2_high_res_series"})

# A fake bucket of daily forecasts: zarr v2, rivers unsorted in chunks of 2 (the last padded);
# members 1, 2 and 52 over 3 hourly times; member 52 NaN at its last time.
DAY = datetime(2026, 12, 20, tzinfo=UTC)
RIVIDS = [710000003, 710000001, 710000005, 710000002, 710000004]
MEMBERS, OFFSETS = [1, 2, 52], [0, 3600, 7200]
BLOSC = {"id": "blosc", "cname": "zstd", "clevel": 3, "shuffle": 2, "blocksize": 0}
objects: dict[str, bytes] = {"index.html": b""}


def forecast(day):
    name, codec = f"{day:%Y%m%d}00.zarr", numcodecs.get_codec(BLOSC)
    q = np.zeros((len(MEMBERS), len(OFFSETS), len(RIVIDS)), np.float32)
    for m, member in enumerate(MEMBERS):
        for r in range(len(RIVIDS)):
            q[m, :, r] = day.day * 100 + member + r * 0.5  # exact in float32
    q[2, 2, :] = np.nan
    metadata = {}
    for path, values, chunks, dtype, attrs in (
        ("Qout", q, (3, 3, 2), "<f4", {"_ARRAY_DIMENSIONS": ["ensemble", "time", "rivid"],
                                       "units": "m3 s-1"}),
        ("rivid", RIVIDS, (2,), "<i4", {"_ARRAY_DIMENSIONS": ["rivid"]}),
        ("time", OFFSETS, (3,), "<i4", {"_ARRAY_DIMENSIONS": ["time"],
                                        "units": f"seconds since {day:%Y-%m-%d}"}),
        ("ensemble", MEMBERS, (3,), "<i8", {"_ARRAY_DIMENSIONS": ["ensemble"]}),
    ):
        values = np.asarray(values, dtype)
        metadata[f"{path}/.zarray"] = {
            "chunks": list(chunks), "compressor": BLOSC, "dtype": np.dtype(dtype).str,
            "fill_value": None, "filters": None, "order": "C", "shape": list(values.shape),
            "zarr_format": 2}
        metadata[f"{path}/.zattrs"] = attrs
        step = chunks[-1]
        for i in range(-(-values.shape[-1] // step)):
            part = values[..., i * step : (i + 1) * step]
            pad = step - part.shape[-1]
            if pad:
                part = np.concatenate([part, np.zeros((*part.shape[:-1], pad), dtype)], axis=-1)
            index = ".".join(["0"] * (values.ndim - 1) + [str(i)])
            objects[f"{name}/{path}/{index}"] = codec.encode(np.ascontiguousarray(part))
    objects[f"{name}/.zmetadata"] = json.dumps(
        {"metadata": metadata, "zarr_consolidated_format": 1}).encode()


def get(url):
    key = url.removeprefix(f"{geoglows.URL}/")
    if key not in objects:
        raise urllib.error.HTTPError(url, 404, "Not Found", None, None)
    return objects[key]


geoglows._get = get
geoglows._list_top = lambda: sorted({k.split("/")[0] + "/" for k in objects if "/" in k})
ingest.catalog = lambda: cat
TABLE = ("public", "geoglows_v2_high_res")

for d in range(3):
    forecast(DAY + timedelta(days=d))
first = ingest.ingest_geoglows_streamflow(end=DAY + timedelta(days=2), lookback_days=2)
print("FIRST", first)
# rivers 710000001, 710000004 (710000005's gage is inactive); 3 forecasts x 2 rivers x 2 hours
assert (first["rivers"], first["found"], first["read"], first["empty"]) == (2, 3, 3, []), first
assert (first["rows"], first["commits"], first["series_added"]) == (12, 3, 2), first
stored = cat.load_table(TABLE).scan().to_arrow().to_pylist()
assert {(r["series_key"], r["value_time"], r["value"]) for r in stored
        if r["reference_time"] == DAY} == {
    ("710000001", DAY, 2052.5), ("710000001", DAY + timedelta(hours=1), 2052.5),
    ("710000004", DAY, 2054.0), ("710000004", DAY + timedelta(hours=1), 2054.0)}, stored
print("FIRST OK")

# The next run reads only the forecast after the latest: a new day, and one gone (404).
forecast(DAY + timedelta(days=3))
objects["2026122400.zarr/Qout/0.0.0"] = b""  # listed, but its metadata isn't there yet
nxt = ingest.ingest_geoglows_streamflow(end=DAY + timedelta(days=4))
print("NEXT", nxt)
assert nxt["start"] == (DAY + timedelta(days=2, microseconds=1)).isoformat(), nxt
assert (nxt["found"], nxt["read"], nxt["empty"], nxt["rows"]) == (
    2, 1, ["2026122400.zarr"], 4), nxt
assert cat.load_table(TABLE).scan().to_arrow().num_rows == 16
print("NEXT OK")

# A backfill over what's there upserts: no new rows.
again = ingest.ingest_geoglows_streamflow(start=DAY, end=DAY + timedelta(days=1))
assert (again["read"], again["rows"], again["series_added"]) == (2, 8, 0), again
assert cat.load_table(TABLE).scan().to_arrow().num_rows == 16
print("BACKFILL OK")
