"""Checks of mean areal values in the warehouse, shared by the per-source notebooks in this folder.

1. Completeness: rows per period against basins with weights x steps the source published; duplicates, NaN.
2. Exactness: an independent recompute with exactextract, from the polygons and the source grid (not the stored
   weights), compared with the warehouse values.
3. Summaries for a plausibility read: ranges, largest values, totals or means per group.
"""
import tempfile
from dataclasses import dataclass
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import rioxarray  # noqa: F401
import xarray as xr
from exactextract import exact_extract

WEIGHTS_TABLE = "grid_pixel_coverage_weights"


@dataclass
class Target:
    """The rows a mean areal run wrote: one configuration and variable for a polygon layer over a time range."""

    catalog: str  # "<catalog>.<namespace>"
    table: str
    configuration_name: str
    variable_name: str
    location_id_prefix: str
    start: str
    end: str
    time_column: str = "value_time"

    @property
    def full_table(self) -> str:
        return f"{self.catalog}.{self.table}"

    @property
    def where(self) -> str:
        return (
            f"configuration_name = '{self.configuration_name}' AND variable_name = '{self.variable_name}' "
            f"AND location_id LIKE '{self.location_id_prefix}-%' "
            f"AND {self.time_column} BETWEEN TIMESTAMP '{self.start}' AND TIMESTAMP '{self.end}'"
        )


def sql_list(values) -> str:
    """Values as a SQL IN list; timestamps as TIMESTAMP literals."""
    if isinstance(values, pd.DatetimeIndex) or (len(values) and isinstance(values[0], pd.Timestamp)):
        return ", ".join(f"TIMESTAMP '{pd.Timestamp(v)}'" for v in values)
    return ", ".join(f"'{v}'" for v in values)


# 1. Completeness

def weighted_locations(spark, target: Target, grid_name: str) -> pd.Index:
    """Locations of the layer with weights on the grid: the ones a run should write."""
    return pd.Index(spark.sql(f"""
        SELECT DISTINCT location_id FROM {target.catalog}.{WEIGHTS_TABLE}
        WHERE grid_name = '{grid_name}' AND location_id LIKE '{target.location_id_prefix}-%'
    """).toPandas()["location_id"]).sort_values()


def summary_by_period(spark, target: Target, period: str = "year", keys=("location_id", "value_time")) -> pd.DataFrame:
    """Rows, locations, steps, duplicate keys, NaN, negatives and the value range per period of the time column.

    ``period`` is a Spark ``date_trunc`` unit (year, month, day); ``keys`` are the columns a row is unique by.
    """
    t = target.time_column
    return spark.sql(f"""
        SELECT
            date_trunc('{period}', {t}) AS period,
            count(*) AS rows,
            count(*) - count(DISTINCT {", ".join(keys)}) AS duplicates,
            count(DISTINCT location_id) AS locations,
            count(DISTINCT {t}) AS steps,
            sum(CASE WHEN isnan(value) OR value IS NULL THEN 1 ELSE 0 END) AS nan,
            sum(CASE WHEN value < 0 THEN 1 ELSE 0 END) AS negative,
            min(value) AS min,
            avg(value) AS mean,
            max(value) AS max,
            collect_set(unit_name) AS units
        FROM {target.full_table}
        WHERE {target.where}
        GROUP BY 1 ORDER BY 1
    """).toPandas()


def locations_with_rows(spark, target: Target) -> pd.Index:
    return pd.Index(spark.sql(
        f"SELECT DISTINCT location_id FROM {target.full_table} WHERE {target.where}"
    ).toPandas()["location_id"]).sort_values()


def rows_per_step(spark, target: Target) -> pd.Series:
    """Rows at each step of the time column."""
    t = target.time_column
    return spark.sql(
        f"SELECT {t}, count(*) AS rows FROM {target.full_table} WHERE {target.where} GROUP BY 1"
    ).toPandas().set_index(t)["rows"].sort_index()


def short_steps(rows: pd.Series, source_steps: pd.DatetimeIndex, n_locations: int) -> pd.Series:
    """Source steps with fewer than ``n_locations`` rows (0 for steps with none), where rows were skipped."""
    rows = rows.reindex(source_steps, fill_value=0)
    return rows[rows < n_locations]


def locations_at(spark, target: Target, step) -> pd.Index:
    """Locations with a row at one step."""
    return pd.Index(spark.sql(
        f"SELECT location_id FROM {target.full_table} WHERE {target.where} "
        f"AND {target.time_column} = TIMESTAMP '{pd.Timestamp(step)}'"
    ).toPandas()["location_id"])


# 2. Exactness

def largest_values(spark, target: Target, n: int = 5) -> pd.DataFrame:
    """The ``n`` largest values: extremes are where a wrong pixel or scale would show most."""
    t = target.time_column
    return spark.sql(f"""
        SELECT location_id, {t}, value FROM {target.full_table}
        WHERE {target.where} ORDER BY value DESC LIMIT {n}
    """).toPandas()


def warehouse_values(spark, target: Target, location_ids, times) -> pd.DataFrame:
    """Warehouse rows for the given locations and times."""
    t = target.time_column
    return spark.sql(f"""
        SELECT location_id, {t}, value AS warehouse FROM {target.full_table}
        WHERE {target.where} AND location_id IN ({sql_list(location_ids)}) AND {t} IN ({sql_list(times)})
    """).toPandas()


def prepare_polygons(polygons: gpd.GeoDataFrame, crs) -> gpd.GeoDataFrame:
    """Polygons in the grid's CRS, repairing only invalid ones (as the weights flow does), keyed by location_id."""
    polygons = polygons[["id", "geometry"]].rename(columns={"id": "location_id"}).to_crs(crs)
    invalid = ~polygons.is_valid
    polygons.loc[invalid, "geometry"] = polygons.geometry[invalid].make_valid(method="structure", keep_collapsed=False)
    return polygons


def exactextract_means(
    grid: xr.DataArray, polygons: gpd.GeoDataFrame, step_dim: str, x_dim: str, y_dim: str
) -> pd.DataFrame:
    """Each polygon's coverage-weighted mean of each step of a loaded grid window, with exactextract.

    - ``grid``: (step, y, x) values in the source's units, NaN where missing, with a CRS.
    - ``polygons``: from ``prepare_polygons``, in the grid's CRS.

    On a geographic grid each pixel is also weighted by its area (cos(latitude)), as the flow does. NaN pixels are
    skipped; ``valid_fraction`` is the weighted share of the polygon's pixels that weren't NaN, since the flow writes
    no row when it is below its ``min_valid_coverage``.
    """
    grid = grid.transpose(step_dim, y_dim, x_dim).rename({x_dim: "x", y_dim: "y"})
    grid = grid.sortby("y", ascending=False).sortby("x")  # north-up for GeoTIFFs
    crs = grid.rio.crs
    grid = xr.DataArray(grid.values.astype("float64"), coords=grid.coords, dims=grid.dims).rio.write_crs(crs)
    template = grid.isel({step_dim: 0}, drop=True)
    if crs.is_geographic:
        area = np.cos(np.deg2rad(template.y)) * xr.ones_like(template)
    else:
        area = xr.ones_like(template)
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        area_path = Path(tmp) / "area.tif"
        area.rio.write_crs(crs).rio.to_raster(area_path)
        for step in grid[step_dim].values:
            values = grid.sel({step_dim: step})
            value_path, valid_path = Path(tmp) / "values.tif", Path(tmp) / "valid.tif"
            values.rio.write_nodata(np.nan, encoded=False).rio.to_raster(value_path)
            values.notnull().astype("float64").rio.write_crs(crs).rio.to_raster(valid_path)
            means = exact_extract(str(value_path), polygons, "weighted_mean", weights=str(area_path),
                                  include_cols=["location_id"], output="pandas")
            valid = exact_extract(str(valid_path), polygons, "weighted_mean", weights=str(area_path),
                                  include_cols=["location_id"], output="pandas")
            rows.append(pd.DataFrame({
                "location_id": means["location_id"],
                "step": step,
                "exactextract": means["weighted_mean"],
                "valid_fraction": valid["weighted_mean"],
            }))
    return pd.concat(rows, ignore_index=True)


def compare(independent: pd.DataFrame, warehouse: pd.DataFrame, min_valid_coverage: float,
            rtol: float = 1e-5, atol: float = 0.0) -> pd.DataFrame:
    """Join the recompute (``location_id``, ``step``, ``exactextract``, ``valid_fraction``; already in the warehouse's
    units) with warehouse rows (``location_id``, ``step``, ``warehouse``), and judge each pair.

    A row is expected where enough of the polygon was valid; then its value must match.
    """
    check = independent.merge(warehouse, on=["location_id", "step"], how="left")
    check["row_expected"] = check["valid_fraction"] >= min_valid_coverage
    check["row_found"] = check["warehouse"].notna()
    check["matches"] = np.where(
        check["row_expected"],
        check["row_found"] & np.isclose(check["warehouse"], check["exactextract"], rtol=rtol, atol=atol),
        ~check["row_found"],
    )
    return check


def assert_matches(check: pd.DataFrame) -> None:
    bad = check[~check["matches"]]
    if not bad.empty:
        raise AssertionError(f"{len(bad)} of {len(check)} values differ from exactextract:\n{bad.head(20)}")
    diff = (check["warehouse"] - check["exactextract"]).abs()
    print(f"All {len(check)} values match exactextract ({int(check['row_found'].sum())} rows; "
          f"max abs difference {diff.max():.3g}).")
