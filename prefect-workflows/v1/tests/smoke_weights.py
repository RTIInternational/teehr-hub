"""Smoke test: the weights flow on a local repo and a throwaway local catalog, in the gridded image.

    docker build --build-arg TEEHR_CORE_VERSION=<commit> --build-arg TEEHR_ICECHUNK_VERSION=<commit> \
        -t teehr-prefect-v1-gridded:test prefect-workflows/v1
    docker run --rm -v "$PWD/prefect-workflows/v1/tests:/smoke:ro" teehr-prefect-v1-gridded:test \
        sh -c "pip install -q --user 'sqlalchemy>=2' pyyaml; python /smoke/smoke_weights.py"
"""

import json
import os
import tempfile
from pathlib import Path

import httpx
import icechunk as ic
import numpy as np
import pandas as pd
import pyarrow as pa
import rioxarray  # noqa: F401
import xarray as xr
import yaml
from prefect.testing.utilities import prefect_test_harness
from pyiceberg.catalog.sql import SqlCatalog
from teehr_core import warehouse as wh
from teehr_core.model.dataset_types import WEIGHTS_SORT, layer_columns, weights_columns

import flows.report as report
import flows.weights as w
from flows.gridded_inputs import BuildWeightsInput

ROOT = Path(w.__file__).resolve().parents[1]
os.environ.setdefault("ICECHUNK_BUCKET", "bucket")
for file in ("prefect-local.yaml", "prefect-remote.yaml"):
    for d in yaml.safe_load((ROOT / file).read_text())["deployments"]:
        if d["entrypoint"] == "flows/weights.py:build_weights":
            unknown = set(d["parameters"]["args"]) - set(BuildWeightsInput.model_fields)
            assert not unknown, f"{file}:{d['name']} has unknown fields {unknown}"
            BuildWeightsInput.model_validate(d["parameters"]["args"])

tmp = tempfile.mkdtemp()

# A repo on a 4 x 4 grid of quarter degrees (EPSG:4326), named test_grid
storage = ic.local_filesystem_storage(f"{tmp}/repo")
session = ic.Repository.create(storage).writable_session("main")
x = -100 + 0.125 + 0.25 * np.arange(4)
y = 41 - 0.125 - 0.25 * np.arange(4)
time = pd.date_range("2026-01-01", periods=2, freq="h")
grid = xr.Dataset({"RAINRATE": (("time", "y", "x"), np.zeros((2, 4, 4), "float32"))},
                  coords={"time": time, "y": y, "x": x}).rio.write_crs("EPSG:4326")  # fmt: skip
xr.Dataset(attrs={"append_dim": "time", "grid_name": "test_grid", "data_group": "/data"}).to_zarr(
    session.store, mode="w", zarr_format=3, consolidated=False
)
grid.to_zarr(session.store, group="/data", mode="a", zarr_format=3, consolidated=False)
session.commit("grid")
w.gu.build_icechunk_s3_storage = lambda bucket, prefix, **kw: storage

# A layer: b1 covers the two north-west cells, b2 half of one cell, b3 is outside the grid
cat = SqlCatalog("t", uri=f"sqlite:///{tmp}/c.db", warehouse=f"file://{tmp}/w")
cat.create_namespace("public")


def make(name, columns, key, props, sort=None):
    schema = wh.iceberg_schema(columns, key)
    layout = wh.Layout(sort=tuple(sort or key), properties=props)
    return cat.create_table(("public", name), schema=schema,
                            sort_order=wh.sort_order(schema, layout.sort),
                            properties=wh.table_properties(layout))  # fmt: skip


layer = make("basins", layer_columns(), ["location_key"], {"teehr.type": "layer"})
polygons = pa.table({"location_key": ["b1", "b2", "b3"], "geometry": [
    "POLYGON ((-100 41, -99.5 41, -99.5 40.75, -100 40.75, -100 41))",
    "POLYGON ((-99.25 40.25, -99.125 40.25, -99.125 40, -99.25 40, -99.25 40.25))",
    "POLYGON ((-90 30, -89 30, -89 29, -90 29, -90 30))",
]})  # fmt: skip
layer.append(wh.conform(wh.prepare_layer(polygons, layer_columns()), layer_columns()))
w.catalog = lambda: cat

# The control plane: finds and registers weights datasets, records writes
registered: dict[tuple[str, str], dict] = {}
reports = []


def handle(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    if request.method == "GET" and path == "/v1/projects/public/datasets":
        p = request.url.params
        found = registered.get((p["layer"], p["grid_name"]))
        return httpx.Response(200, json=[found] if found else [])
    if request.method == "POST" and path == "/v1/projects/public/datasets":
        body = json.loads(request.content)
        columns, key = weights_columns()
        props = {"teehr.type": "weights", "teehr.layer": body["layer"],
                 "teehr.grid_name": body["grid_name"],
                 "teehr.weights_method": body["weights_method"]}
        make(body["name"], columns, key, props, sort=WEIGHTS_SORT)
        out = {"name": body["name"], "kind": "weights", "weights": {
            k: body[k] for k in ("layer", "grid_name", "weights_method")}}  # fmt: skip
        registered[(body["layer"], body["grid_name"])] = out
        return httpx.Response(201, json=out)
    if request.method == "POST" and path.endswith("/writes"):
        reports.append((path, json.loads(request.content)))
        return httpx.Response(201, json={"id": "w"})
    return httpx.Response(404, json={"detail": f"unexpected {request.method} {path}"})


def client():
    return httpx.Client(base_url="http://cp", transport=httpx.MockTransport(handle))


w.control_plane = client
report.control_plane = client

with prefect_test_harness():
    args = {"repo_name": "repo", "layer": "public.basins", "base_prefix": "p"}
    out = w.build_weights(BuildWeightsInput(**args))
    print("RESULT", out)
    assert out["dataset"] == "public.test_grid_basins_weights", out
    assert out["polygons"] == 2 and out["layer_polygons"] == 3, out
    table = cat.load_table(("public", "test_grid_basins_weights"))
    rows = table.scan().to_arrow().sort_by([(c, "ascending") for c in WEIGHTS_SORT]).to_pylist()
    layer_rows = cat.load_table(("public", "basins")).scan().to_arrow().to_pylist()
    hashes = {r["location_key"]: r["geometry_hash"] for r in layer_rows}
    cells = [(r["location_key"], r["grid_row"], r["grid_col"], round(r["fraction_covered"], 3))
             for r in rows]  # fmt: skip
    assert cells == [("b1", 0, 0, 1.0), ("b1", 0, 1, 1.0), ("b2", 3, 3, 0.5)], cells
    assert all(r["geometry_hash"] == hashes[r["location_key"]] for r in rows), rows
    summary = table.current_snapshot().summary
    assert summary["teehr.source"] == "public.basins", summary
    assert summary["teehr.repo"] == "p/repo", summary
    assert summary["teehr.weights-method"] == "exactextract_coverage", summary
    path, body = reports[-1]
    assert path == "/v1/projects/public/datasets/test_grid_basins_weights/writes", path
    assert body["mode"] == "overwrite" and body["rows"] == 3, body
    assert body["snapshot_id"] == out["snapshot_id"], body

    # A rerun finds the dataset and replaces its rows
    again = w.build_weights(BuildWeightsInput(**args))
    assert again["rows"] == 3 and len(registered) == 1, again
    assert len(cat.load_table(("public", "test_grid_basins_weights")).scan().to_arrow()) == 3

    # Another method, or a grid_name the repo doesn't have, is refused
    refused = ((dict(weights_method="centroid"), "holds exactextract_coverage weights"),
               (dict(grid_name="other_grid"), "differs from the repo's grid_name"))
    for bad, message in refused:
        try:
            w.build_weights(BuildWeightsInput(**args, **bad))
        except ValueError as exc:
            assert message in str(exc), exc
        else:
            raise AssertionError(f"{bad} wasn't refused")
print("OK")
