"""Export TEEHR Hub's local seed bundle (``bundle/``) from a deployment (use1).

The bundle is what ``garden deploy`` seeds a local (KinD) control plane with
(teehr-cloud-core's ``control-plane-local-seed``, ``var.localSeed``): the public
datasets the evaluations in ``evaluations/platform`` read, declared as they are on
the deployment and cut to the sites and windows below, and those evaluations.

Run it when the seed should change (new datasets, another window), then commit the
bundle. It reads through the API, so sign in to the deployment first (the ``teehr``
CLI, the ``v1`` branch of RTIInternational/teehr)::

    teehr auth login --api https://control-plane.teehr.rtiamanzi.org
    uv run --project ../teehr --no-sync python seed/export.py

Every row is read as stored (values in the dataset's unit).
"""

import argparse
import json
import shutil
from datetime import date, timedelta
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
from teehr.client import Client

HERE = Path(__file__).parent
BUNDLE = HERE / "bundle"
API = "https://control-plane.teehr.rtiamanzi.org"

#: Legacy's 21 development sites (warehouse/local/setup_utils.py): CONUS, Alaska,
#: Hawaii and Puerto Rico.
SITES = [
    "usgs-02424000", "usgs-03068800", "usgs-01570500", "usgs-01347000",
    "usgs-05443500", "usgs-06770500", "usgs-08313000", "usgs-11421000",
    "usgs-14319500", "usgs-15200280", "usgs-15209700", "usgs-15209750",
    "usgs-15214000", "usgs-16010000", "usgs-16019000", "usgs-16031000",
    "usgs-16060000", "usgs-50010500", "usgs-50011000", "usgs-50011085",
    "usgs-50011128",
]  # fmt: skip
#: Forecasts issued in this window: events at the Kentucky (03068800) and Virginia
#: (02424000) gages on Oct 11-12, New York (01347000) Oct 23, Puerto Rico (50010500)
#: Oct 31 and Hawaii (16060000) Nov 1, each receded by the window's end.
FORECASTS = (date(2026, 10, 5), date(2026, 11, 5))
#: Observations run on past the last forecast's horizon (medium range: 10 days).
OBSERVED = (FORECASTS[0], FORECASTS[1] + timedelta(days=11))
#: A year for the retrospective simulations: water year 2010, the last that NWM
#: 3.0's retrospective and Penn State's models (water years 1993-2010) share.
RETROSPECTIVE = (date(2009, 10, 1), date(2010, 10, 1))

NWM31_FORECASTS = [
    "nwm31_short_range", "nwm31_short_range_hawaii", "nwm31_short_range_puertorico",
    "nwm31_short_range_alaska", "nwm31_medium_range", "nwm31_medium_range_alaska",
    "nwm31_medium_range_blend", "nwm31_medium_range_blend_alaska",
]  # fmt: skip
PSU = ["psu_dhbv_hf", "psu_dprms_hf", "psu_dsacsma_hf", "psu_densemble_hf"]
#: The evaluations to save and run (evaluations/platform; NWM 3.0's forecasts end
#: before the window, so their evaluations aren't here).
EVALUATIONS = [
    "nwmd_nwm31_short_range", "nwmd_nwm31_short_range_alaska",
    "nwmd_nwm31_medium_range", "fcst_nwm31_short_range", "fcst_nwm31_medium_range",
    "retrospective_hourly", "retrospective_daily",
]  # fmt: skip

#: Columns every dataset of a kind has (the rest are declared).
LAYER_COLUMNS = {"location_key", "name", "geometry", "bbox_xmin", "bbox_ymin",
                 "bbox_xmax", "bbox_ymax"}  # fmt: skip
DERIVED = ("percentiles", "climatology", "naive_scale")
TIMESERIES_FIELDS = ("role", "variable", "unit", "statistic", "period",
                     "optional_columns", "location_layer", "time_partition", "source")  # fmt: skip


def quoted(values) -> str:
    return "(" + ", ".join(f"'{v}'" for v in sorted(values)) + ")"


def between(column: str, window: tuple[date, date]) -> str:
    return f"{column} >= '{window[0]}' AND {column} < '{window[1]}'"


def create_body(dataset: dict) -> dict:
    """The body ``POST /datasets`` takes to declare ``dataset`` as it is."""
    kind, name = dataset["kind"], dataset["name"]
    body = {"type": kind, "name": name, "description": dataset["description"]}
    if kind == "layer":
        body["source"] = dataset["layer"]["source"]
        body["attributes"] = [
            {"name": c["name"], "type": c["type"]}
            for c in dataset["columns"]
            if c["name"] not in LAYER_COLUMNS
        ]
    elif kind == "timeseries":
        ts = dataset["timeseries"]
        body |= {k: ts[k] for k in TIMESERIES_FIELDS if ts.get(k) is not None}
        if ts["series_table"] != f"{name}_series":
            body["series_table"] = ts["series_table"]
    elif kind == "crosswalk":
        cw = dataset["crosswalk"]
        body |= {"left": cw["left"], "right": cw["right"], "source": cw["source"]}
    elif kind in DERIVED:
        body["observed"] = dataset["derived"]["observed"]
    else:
        raise ValueError(f"{name}: can't declare a {kind}")
    return body


class Export:
    def __init__(self, client: Client):
        self.client = client
        self.entries: list[dict] = []

    def read(self, dataset: str, filter: str) -> pa.Table:
        rows = self.client.read("public", dataset, filter=filter)
        print(f"  {dataset}: {rows.num_rows:,} rows", flush=True)
        return rows

    def add(self, dataset: str, rows: pa.Table | None = None,
            series: pa.Table | None = None) -> None:  # fmt: skip
        """Declare ``dataset`` (and fill it with ``rows``, its series with
        ``series``)."""
        entry = {"create": create_body(self.client.get_dataset("public", dataset))}
        if entry["create"]["type"] in DERIVED:
            entry["mode"] = "overwrite"  # no key: written whole
        if rows is not None:
            if rows.num_rows == 0:
                raise SystemExit(f"{dataset}: no rows in the window")
            entry["data"] = f"rows/{dataset}.parquet"
            pq.write_table(rows, BUNDLE / entry["data"], compression="zstd")
        if series is not None and series.num_rows:
            entry["series"] = f"rows/{dataset}__series.parquet"
            pq.write_table(series, BUNDLE / entry["series"], compression="zstd")
        self.entries.append(entry)


def export(client: Client) -> None:
    data = BUNDLE / "rows"
    shutil.rmtree(data, ignore_errors=True)
    data.mkdir(parents=True)
    out = Export(client)
    sites = quoted(SITES)

    # The gages: a layer the observations and simulations locate their series on.
    out.add("usgs_gages", out.read("usgs_gages", f"location_key IN {sites}"))

    # Observations: the forecast window and the retrospective year.
    obs = pa.concat_tables([
        out.read("usgs_inst_streamflow", f"series_key IN {sites} AND {between('value_time', OBSERVED)}"),
        out.read("usgs_inst_streamflow", f"series_key IN {sites} AND {between('value_time', RETROSPECTIVE)}"),
    ])  # fmt: skip
    out.add("usgs_inst_streamflow", obs,
            out.read("usgs_inst_streamflow_series", f"series_key IN {sites}"))  # fmt: skip
    daily = f"series_key IN {sites} AND {between('value_time', RETROSPECTIVE)}"
    out.add("usgs_daily_streamflow", out.read("usgs_daily_streamflow", daily),
            out.read("usgs_daily_streamflow_series", f"series_key IN {sites}"))  # fmt: skip

    # NWM 3.1 forecasts at the gages' reaches, and the crosswalk to them.
    links31 = out.read("usgs_nwm31", f"left_key IN {sites}")
    reaches31 = quoted(links31["right_key"].to_pylist())
    issued = between("reference_time", FORECASTS)
    series31 = out.read("nwm31_short_range_series", f"series_key IN {reaches31}")
    for i, name in enumerate(NWM31_FORECASTS):
        rows = out.read(name, f"series_key IN {reaches31} AND {issued}")
        out.add(name, rows, series31 if i == 0 else None)

    # NWM 3.0: its retrospective, located by medium range's series table (declared,
    # without forecasts: they end before the window).
    links30 = out.read("usgs_nwm30", f"left_key IN {sites}")
    reaches30 = quoted(links30["right_key"].to_pylist())
    out.add("nwm30_medium_range")
    retro = f"series_key IN {reaches30} AND {between('value_time', RETROSPECTIVE)}"
    out.add("nwm30_retrospective", out.read("nwm30_retrospective", retro),
            out.read("nwm30_medium_range_series", f"series_key IN {reaches30}"))  # fmt: skip

    out.add("usgs_nwm31", links31)
    out.add("usgs_nwm30", links30)
    out.add("usgs_inst_streamflow_percentiles",
            out.read("usgs_inst_streamflow_percentiles", f"series_key IN {sites}"))  # fmt: skip

    # Penn State's differentiable models (daily, at the gages they cover).
    psu_series = out.read("psu_dhbv_hf_series", f"location_key IN {sites}")
    covered = quoted(psu_series["series_key"].to_pylist())
    for i, name in enumerate(PSU):
        filter = f"series_key IN {covered} AND {between('value_time', RETROSPECTIVE)}"
        out.add(name, out.read(name, filter), psu_series if i == 0 else None)

    bundle = {
        "description": (
            f"TEEHR Hub: legacy's {len(SITES)} development gages; NWM 3.1 forecasts "
            f"issued {FORECASTS[0]} to {FORECASTS[1]}; NWM 3.0 retrospective and "
            f"Penn State models for water year {RETROSPECTIVE[1].year}; the platform evaluations "
            f"of them. Exported from {client.api_url} by seed/export.py."
        ),
        "projects": [
            {"name": "public", "datasets": out.entries},
            {"name": "platform",
             "evaluations": [f"evaluations/{e}.yaml" for e in EVALUATIONS]},
        ],
    }  # fmt: skip
    (BUNDLE / "bundle.json").write_text(json.dumps(bundle, indent=2) + "\n")
    size = sum(f.stat().st_size for f in data.iterdir())
    print(f"wrote {BUNDLE} ({size / 1e6:.1f} MB of data)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--api", default=API, help=f"default: {API}")
    args = parser.parse_args()
    export(Client.from_config(args.api))


if __name__ == "__main__":
    main()
