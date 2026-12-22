"""Smoke test: the gridded ingest flows on local repos and local NWM-like files, in the gridded image.

    docker build --build-arg TEEHR_CORE_VERSION=<commit> --build-arg TEEHR_ICECHUNK_VERSION=<commit> \
        -t teehr-prefect-v1-icechunk:test prefect-workflows/v1
    docker run --rm -v "$PWD/prefect-workflows/v1/tests:/smoke:ro" teehr-prefect-v1-icechunk:test \
        sh -c "pip install -q --user h5netcdf pyyaml; python /smoke/smoke_ingest_gridded.py"
"""

import json
import os
import tempfile
import threading
from pathlib import Path
from types import SimpleNamespace

import icechunk
import numpy as np
import pandas as pd
import xarray as xr
import yaml
from prefect.testing.utilities import prefect_test_harness
from prefect.utilities.callables import parameter_schema
from teehr_icechunk import grid_utils as gu
from teehr_icechunk import prefect as ic_prefect
from teehr_icechunk.sources import listing_frame
from teehr_icechunk.sources.nwm.forcing import NWMForcing

import flows.ingest_gridded as ing
from flows import repos
from flows.gridded_inputs import BuildOverviewsDataInput, IngestGriddedDataInput

ROOT = Path(ing.__file__).resolve().parents[1]
CRS = "+proj=lcc +lat_0=40 +lon_0=-97 +lat_1=30 +lat_2=60 +x_0=0 +y_0=0 +R=6370000 +units=m +no_defs"
ORIGIN = NWMForcing().time_origin()
HOURS = pd.date_range(ORIGIN, periods=48, freq="h")
PACKED_TOL = 2 * 0.075 / 65535  # RAINRATE overviews' packing (max 0.075 in uint16)

# Every v1 gridded deployment's parameters validate, with no field the input model lacks.
os.environ.setdefault("ICECHUNK_BUCKET", "bucket")
for file in ("prefect-local.yaml", "prefect-remote.yaml"):
    for d in yaml.safe_load((ROOT / file).read_text())["deployments"]:
        if "ingest_gridded" not in d["entrypoint"] or not d.get("parameters"):
            continue
        overviews = d["entrypoint"].endswith(":build_overviews")
        model = BuildOverviewsDataInput if overviews else IngestGriddedDataInput
        unknown = set(d["parameters"]["args"]) - set(model.model_fields)
        assert not unknown, f"{file}:{d['name']} has fields {model.__name__} lacks: {unknown}"
        model.model_validate(d["parameters"]["args"])

# A UI run sends every field the form shows, so those derived from the source stay off it.
schema = parameter_schema(ing.ingest_gridded_data).model_dump()
shown = schema["definitions"]["IngestGriddedDataInput"]["properties"]
assert not {"repo_name", "variable_names", "append_dim"} & shown.keys(), shown.keys()


def rate(i):
    return np.float32((i + 1) * 1e-4)


# Local NWM-like files and a local repo in place of the bucket and S3.
tmp = Path(tempfile.mkdtemp())
src = tmp / "src"
src.mkdir()
prefix = f"file://{src}/"
published = []
for i, t in enumerate(HOURS):
    name = f"nwm.{t:%Y%m%d}.t{t:%H}z.analysis_assim.forcing.tm00.conus.nc"
    xr.Dataset(
        {"RAINRATE": (("time", "y", "x"), np.full((1, 40, 50), rate(i), "float32"), {"units": "mm s^-1"})},
        coords={"time": [t], "y": np.arange(40) * 1000.0, "x": np.arange(50) * 1000.0 - 25000.0},
    ).to_netcdf(src / name, engine="h5netcdf")
    # The listed modified time is the file's own, as in a bucket: references are checked against it
    modified = pd.Timestamp("2026-09-01")
    os.utime(src / name, (modified.timestamp(),) * 2)
    published.append({"time": t, "url": f"{prefix}{name}", "status": "stable", "last_modified": modified})

config = icechunk.RepositoryConfig.default()
config.set_virtual_chunk_container(
    icechunk.VirtualChunkContainer(prefix, icechunk.local_filesystem_store(str(src))))
access = {prefix: icechunk.credentials.LocalFileSystemAccess}


def storage(name):
    return icechunk.local_filesystem_storage(str(tmp / name))


def opener(name):
    def open_repo(*_, **__):
        kwargs = {"config": config, "authorize_virtual_chunk_access": access}
        if icechunk.Repository.exists(storage(name)):
            return icechunk.Repository.open(storage(name), **kwargs)
        return icechunk.Repository.create(storage(name), **kwargs)
    return open_repo


def use_repo(name):
    open_repo = opener(name)
    ing.configure_icechunk_s3_repo = open_repo
    gu.configure_icechunk_s3_repo = open_repo  # the run model's
    gu.build_icechunk_s3_storage = lambda **_: storage(name)
    gu.open_repo_for_reading = open_repo
    return open_repo


NWMForcing.source_bucket = property(lambda self: prefix.rstrip("/"))
NWMForcing.store_kwargs = property(lambda self: {})
NWMForcing.list_files = lambda self, start, end: listing_frame(
    [r for r in published if start <= r["time"] <= end])


def run(**kwargs):
    ing.ingest_gridded_data(IngestGriddedDataInput(
        source={"type": "nwm", "bucket": "s3://noaa-nwm-pds"}, start_dt=HOURS[0].isoformat(),
        end_dt=HOURS[-1].isoformat(), write_mode="upsert", fallback_source_crs=CRS, overview_factors=[2],
        dest_bucket="unused", base_prefix="unused", ignore_unreadable_file=False, **kwargs,
    ))


def check(open_repo):
    store = open_repo().readonly_session("main").store
    refs = xr.open_zarr(store, group="references", consolidated=False)
    overview = xr.open_zarr(store, group="overviews/2", consolidated=False)
    assert (refs.status.values == 2).all() and (overview.status.values == 2).all()
    for i in range(len(HOURS)):
        assert float(refs.RAINRATE.isel(time=i, y=3, x=4)) == rate(i)
        assert abs(float(overview.RAINRATE.isel(time=i, y=1, x=2)) - rate(i)) <= PACKED_TOL
    # The teehr names legacy readers (mean areal values, the dashboard) use
    attrs = refs.RAINRATE.attrs
    assert (attrs["teehr:variable_name"], attrs["teehr:unit_name"]) == ("rainrate_hourly_mean", "mm/s"), attrs


# The commit is reported to the repo registry when the repo is under the served prefix
reports = []
ing.report_repo = lambda *args, **kwargs: reports.append((args, kwargs))
ing.served_prefix = lambda: "unused"

with prefect_test_harness():
    # In this run: references, then overviews
    open_repo = use_repo("in_process")
    run()
    check(open_repo)
    [(args, kwargs)] = reports
    assert args[0] == "public" and args[2] == f"s3://unused/unused/{args[1]}", args
    assert kwargs["mode"] == "upsert", kwargs
    assert (kwargs["first_step"], kwargs["last_step"]) == (HOURS[0], HOURS[-1]), kwargs
    state = repos.repo_state(open_repo())
    assert (state["grid_name"], state["append_dim"]) == ("nwm30_conus_forcing", "time"), state
    assert [v["name"] for v in state["variables"]] == ["RAINRATE"], state["variables"]
    assert (state["first_step"], state["last_step"]) == (HOURS[0].isoformat(), HOURS[-1].isoformat()), state
    # Again: every step is written already, so the report names none
    run()
    assert (reports[-1][1]["first_step"], reports[-1][1]["last_step"]) == (None, None), reports[-1]
    ing.served_prefix = lambda: "icechunk"  # a copy elsewhere isn't reported

    # Fanned out: segments of a day as child runs, from their JSON parameters
    stages = []
    # One at a time: a local filesystem repo isn't safe for concurrent commits (S3's conditional writes are)
    one_at_a_time = threading.Lock()

    def run_deployment(name, parameters, job_variables, timeout, flow_run_name):
        assert name == ing.CHILD_DEPLOYMENT, name
        params = json.loads(json.dumps(parameters))
        stages.append(params["stage"])
        with one_at_a_time:
            ing.process_gridded_segment.fn(**params)
        return SimpleNamespace(name=flow_run_name, state=SimpleNamespace(is_completed=lambda: True))

    ic_prefect.run_deployment = run_deployment
    NWMForcing.manifest_split_steps = property(lambda self: 24)
    open_repo = use_repo("fanned_out")
    run(max_child_runs=2, segment_steps=24, num_shard_chunks=6)
    assert stages.count("references") == 2 and stages.count("overviews") == 2, stages
    check(open_repo)
    assert len(reports) == 2, reports

print("OK")
