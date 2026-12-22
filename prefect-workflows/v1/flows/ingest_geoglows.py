"""Ingest GEOGLOWS v2 streamflow forecasts at the gages' rivers.

One member, the high-resolution run (member 52: hourly, 10 days), into
``geoglows_v2_high_res``, with no ``member`` column. :mod:`teehr_core.fetch.geoglows` reads
the daily forecasts' zarrs from GEOGLOWS' public S3 bucket; :func:`flows.write.write_rows`
writes them. The rivers are the crosswalk's (``usgs_geoglows_v2``), for the USGS gages
matching ``where``, as the NWM and NRDS ingests find their reaches.

Each forecast is read whole (about 11 GB of chunks for ~7,400 rivers: a chunk holds every
member and time of 686 rivers) and written whole, in one commit, so a run reads only the
forecasts after the dataset's latest: a forecast is either in the dataset or read again.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pyarrow as pa
from prefect import flow, get_run_logger, task
from teehr_core.fetch import geoglows

from flows.catalog import catalog
from flows.ingest_nwm import latest_cycle, reaches
from flows.write import write_rows


@task(retries=2, retry_delay_seconds=300, persist_result=False,
      task_run_name="read {forecast.name}")  # fmt: skip
def read(forecast: geoglows.Forecast, rivers: list[str], member: int,
         workers: int) -> pa.Table | None:  # fmt: skip
    """Read one forecast's rows at the rivers; retried, so a blip doesn't fail the run.

    Parameters
    ----------
    forecast : geoglows.Forecast
        From :func:`teehr_core.fetch.geoglows.forecasts`.
    rivers : list[str]
        The rivers' series keys (GEOGLOWS v2 river ids).
    member : int
        The ensemble member.
    workers : int
        Chunks read at once.

    Returns
    -------
    pa.Table or None
        The forecast's rows in one table (written in one commit), or None when it has none at
        the rivers or is gone.

    Examples
    --------
    >>> read(found[0], rivers, geoglows.HIGH_RES, 16)
    """
    tables = list(geoglows.read_points([forecast], rivers, member=member, workers=workers,
                                       batch_chunks=1_000_000))  # fmt: skip
    return pa.concat_tables(tables) if tables else None


@flow(name="ingest-geoglows-streamflow", log_prints=True)
def ingest_geoglows_streamflow(
    dataset: str = "geoglows_v2_high_res",
    namespace: str = "public",
    crosswalk: str = "usgs_geoglows_v2",
    observed: str = "usgs_inst_streamflow",
    where: str = "is_active == True and has_inst_discharge == True",
    member: int = geoglows.HIGH_RES,
    lookback_days: int = 1,
    start: datetime | None = None,
    end: datetime | None = None,
    workers: int = 16,
) -> dict[str, Any]:
    """Read the forecasts from ``start`` up to ``end`` at the rivers and write them.

    The rivers are ``crosswalk``'s right keys for ``observed``'s gages. New series rows get
    no ``location_key``: rivers have no location layer, and evaluations reach the gages
    through the crosswalk.

    Parameters
    ----------
    dataset : str, default "geoglows_v2_high_res"
    namespace : str, default "public"
    crosswalk : str, default "usgs_geoglows_v2"
        Pairs ``observed``'s gages (left) with the rivers (right, their river ids).
    observed : str, default "usgs_inst_streamflow"
        The dataset whose location layer holds the gages.
    where : str
        A row filter on the gages' layer: the rivers of the gages matching it.
    member : int, default 52
        The ensemble member (:data:`teehr_core.fetch.geoglows.HIGH_RES`); the dataset holds
        one.
    lookback_days : int, default 1
        For a dataset without rows and no ``start``: read from midnight UTC this many days
        before ``end``.
    start, end : datetime, optional
        The window of forecasts (both included; their cycles are 00 UTC). ``start`` defaults
        to just after the dataset's latest forecast; ``end`` to now. A ``start`` at or before
        the latest reads those forecasts again (their rows are upserted): a backfill.
    workers : int, default 16
        Chunks read at once (each about 15 MB stored, 40 MB decoded).

    Returns
    -------
    dict
        The dataset, rivers, the forecasts found, read and empty (none at the rivers, or
        gone), the window, and :func:`flows.write.write_rows`' summary.

    Examples
    --------
    The scheduled run: the forecasts since the dataset's latest.

    >>> ingest_geoglows_streamflow()

    A backfill of December 2026.

    >>> ingest_geoglows_streamflow(start=datetime(2026, 12, 1, tzinfo=UTC),
    ...                            end=datetime(2026, 12, 31, tzinfo=UTC))
    """
    log = get_run_logger()
    cat = catalog()
    rivers = reaches(cat, namespace, crosswalk, observed, where)
    if not rivers:
        raise ValueError(f"no rivers in {namespace}.{crosswalk} for {where!r}")
    end = end or datetime.now(UTC)
    if start is None:
        latest = latest_cycle(cat, namespace, dataset)
        start = latest + timedelta(microseconds=1) if latest else (
            end - timedelta(days=lookback_days)
        ).replace(hour=0, minute=0, second=0, microsecond=0)  # fmt: skip
    found = geoglows.forecasts(start, end)
    log.info("GEOGLOWS member %d: %d rivers, %d forecasts (%s to %s) into %s.%s", member,
             len(rivers), len(found), start, end, namespace, dataset)  # fmt: skip

    done: list[str] = []
    empty: list[str] = []

    def batches():
        for forecast in found:
            rows = read(forecast, rivers, member, workers)
            if rows is None:
                empty.append(forecast.name)
                log.warning("%s: no rows at the rivers (or gone)", forecast.name)
                continue
            done.append(forecast.name)
            yield rows

    written = write_rows(cat, namespace, dataset, batches(), unit=geoglows.UNIT, commit_rows=1)
    return {"dataset": dataset, "member": member, "rivers": len(rivers), "found": len(found),
            "read": len(done), "empty": empty, "start": start.isoformat(),
            "end": end.isoformat(), **written}  # fmt: skip
