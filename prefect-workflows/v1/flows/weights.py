"""Build a layer's coverage weights on an Icechunk repo's grid into its v1 weights dataset.

The legacy weights flow (``workflows/ingests/pixel_coverage_weights.py``) on v1: teehr-icechunk
computes each polygon's coverage of the grid's cells (exactextract) from the layer's polygons and
the repo's grid, and teehr-core's ``WeightsDatasets`` writes them into the layer's weights
dataset on that grid, registered here on first use. A run replaces the dataset whole, so cells
and polygons the layer no longer has go. Every variable and repo on the grid shares the weights.
"""

import logging
import re
from typing import Any

import geopandas as gpd
import pyarrow as pa
import pyarrow.compute as pc
import rioxarray  # noqa: F401 -- the template's .rio accessor
from prefect import flow, get_run_logger, runtime
from teehr_core.warehouse import WeightsDatasets
from teehr_icechunk import grid_utils as gu
from teehr_icechunk import read, zonal
from teehr_icechunk.weights import weights_table

from flows.auth import control_plane, detail
from flows.catalog import catalog
from flows.gridded_inputs import BuildWeightsInput
from flows.report import report_write

# Show the package's progress in the run logs (PREFECT_LOGGING_EXTRA_LOGGERS sets no level)
logging.getLogger("teehr_icechunk").setLevel(logging.INFO)

NAME_PATTERN = re.compile(r"^[a-z][a-z0-9_]{0,59}$")


@flow(flow_run_name="build-weights", timeout_seconds=3 * 60 * 60)
def build_weights(args: BuildWeightsInput) -> dict[str, Any]:
    """Build ``args.layer``'s weights on ``args.repo_name``'s grid; returns what was written."""
    log = get_run_logger()
    namespace = args.namespace
    # The layer as the weights dataset records it: its name in the same project
    layer = args.layer.removeprefix(f"{namespace}.")

    storage = gu.build_icechunk_s3_storage(
        args.dest_bucket, f"{args.base_prefix}/{args.repo_name}", **args.s3_storage_kwargs
    )
    session = read.open_repo(storage).readonly_session(branch="main")
    store = session.store
    grid_name = _grid_name(read.read_grid_spec(store).grid_name, args.grid_name)
    grid = read.open_data(store, decode_coords="all", chunks=None)
    variable = args.grid_variable_name or next(iter(grid.data_vars))
    log.info(f"Grid {grid_name} from {args.repo_name} at {session.snapshot_id} ({variable}).")

    layer_table = catalog().load_table(_table_name(namespace, layer))
    current = layer_table.current_snapshot()
    if current is None:
        raise ValueError(f"Layer {layer} is empty")
    polygons = _polygons(layer_table, current.snapshot_id)
    log.info(f"{len(polygons)} polygons from {layer} at snapshot {current.snapshot_id}.")

    weights = zonal.weights_for_grid(
        grid[variable], polygons, x_dim=args.x_dim, y_dim=args.y_dim,
        min_coverage=args.min_valid_coverage,
    )  # fmt: skip
    name = _weights_dataset(namespace, layer, grid_name, args.weights_method,
                            args.dataset_name or f"{grid_name}_{layer}_weights")  # fmt: skip
    writer = WeightsDatasets(
        catalog, namespace, {(grid_name, layer): name},
        producer=f"prefect:{runtime.flow_run.name or 'local'}",
        layer_snapshot=current.snapshot_id,
        properties={
            "teehr.repo": f"{args.base_prefix}/{args.repo_name}",
            "teehr.repo-snapshot": session.snapshot_id,
            "teehr.weights-method": args.weights_method,
            "teehr.min-coverage": str(args.min_valid_coverage),
        },
    )  # fmt: skip
    table = weights_table(weights, grid_name, layer)
    writer.write(table)
    snapshot = writer.snapshots[(grid_name, layer)]
    polygons_weighted = int(weights["location_key"].nunique())
    log.info(f"Wrote {table.num_rows} weights of {polygons_weighted} polygons to "
             f"{namespace}.{name} (snapshot {snapshot}).")  # fmt: skip
    report_write(namespace, name, mode="overwrite", rows=table.num_rows, snapshot_id=snapshot,
                 notes=[f"{layer} at snapshot {current.snapshot_id} on {grid_name} from "
                        f"{args.repo_name} at {session.snapshot_id}"])  # fmt: skip
    return {"dataset": f"{namespace}.{name}", "rows": table.num_rows, "snapshot_id": snapshot,
            "polygons": polygons_weighted, "layer_polygons": len(polygons)}  # fmt: skip


def _grid_name(stored: str | None, given: str | None) -> str:
    """The repo's grid_name, or the one given; refused if they differ (weights would index the
    wrong cells) or neither is set."""
    if given and stored and given != stored:
        raise ValueError(f"grid_name {given!r} differs from the repo's grid_name {stored!r}")
    name = given or stored
    if not name:
        raise ValueError("The repo has no grid_name attribute: set grid_name")
    return name


def _table_name(namespace: str, ref: str) -> tuple[str, str]:
    """A dataset reference (``name``, or ``<project>.<name>``) as a table name."""
    other, _, name = ref.rpartition(".")
    return (other, name) if other else (namespace, ref)


def _polygons(layer, snapshot_id: int) -> gpd.GeoDataFrame:
    """The layer's polygons at ``snapshot_id``, keyed by ``location_key`` (EPSG:4326)."""
    rows = layer.scan(selected_fields=("location_key", "geometry"), snapshot_id=snapshot_id)
    data = rows.to_arrow()
    geometry = gpd.GeoSeries.from_wkb(pc.cast(data["geometry"], pa.binary()).to_numpy(
        zero_copy_only=False), crs="EPSG:4326")  # fmt: skip
    return gpd.GeoDataFrame({"location_key": data["location_key"].to_numpy(zero_copy_only=False)},
                            geometry=geometry)  # fmt: skip


def _weights_dataset(namespace: str, layer: str, grid_name: str, method: str, name: str) -> str:
    """The layer's weights dataset on the grid, registered with ``name`` if it has none.

    A layer has one per grid, so one with another method is refused, not replaced.
    """
    url = f"/v1/projects/{namespace}/datasets"
    with control_plane() as api:
        resp = api.get(url, params={"kind": "weights", "layer": layer, "grid_name": grid_name})
        if resp.is_error:
            raise RuntimeError(f"finding {layer}'s weights on {grid_name} ({resp.status_code}): "
                               f"{detail(resp)}")  # fmt: skip
        found = resp.json()
        if found:
            held = found[0]["weights"]["weights_method"]
            if held != method:
                raise ValueError(f"{namespace}.{found[0]['name']} holds {held} weights; "
                                 f"delete it to build {method} weights")  # fmt: skip
            return str(found[0]["name"])
        if not NAME_PATTERN.match(name):
            raise ValueError(f"{name!r} isn't a valid dataset name: set dataset_name")
        body = {"type": "weights", "name": name, "layer": layer, "grid_name": grid_name,
                "weights_method": method,
                "description": f"Coverage of {layer}'s polygons on {grid_name}"}  # fmt: skip
        resp = api.post(url, json=body)
        if resp.is_error:
            raise RuntimeError(f"registering {namespace}.{name} ({resp.status_code}): "
                               f"{detail(resp)}")  # fmt: skip
        get_run_logger().info(f"Registered {namespace}.{name}.")
        return name
