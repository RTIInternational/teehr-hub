"""Weights and mean areal through the control plane (ADR-0021 in teehr-cloud-core).

The control plane does the work as jobs, acting as their caller (ADR-0014) and fanning mean
areal segments out across pods. These flows only start its runs (``POST .../runs``) and wait
for them (:mod:`flows.runs`), one at a time, as the v1 flows' service account.

- ``build_weights``: a weights run per layer, on a registered repo's grid.
- ``compute_mean_areal``: mean areal runs over a window, a run per ``months_per_run`` months
  (tables are partitioned by month), so a backfill commits month by month and a rerun
  replaces rather than duplicates.
"""

import time
from datetime import UTC, datetime, timedelta
from typing import Any

import pandas as pd
from prefect import flow, get_run_logger

from flows.auth import control_plane, detail
from flows.runs import start_run, wait_run


def _run(project: str, body: dict[str, Any], label: str, poll_seconds: float,
         timeout_hours: float) -> dict[str, Any]:  # fmt: skip
    """Start a run of ``body`` in ``project`` and wait for it."""
    log = get_run_logger()
    deadline = time.monotonic() + timeout_hours * 3600
    body = {k: v for k, v in body.items() if v is not None}
    with control_plane() as api:
        resp = start_run(api, f"/v1/projects/{project}/runs", body, label=label,
                         poll_seconds=poll_seconds, deadline=deadline)  # fmt: skip
        if resp.is_error:
            raise RuntimeError(f"{label}: couldn't start a run ({resp.status_code}): {detail(resp)}")
        run = resp.json()
        log.info("%s: run %s started", label, run["id"])
        return wait_run(api, project, run, label=label, poll_seconds=poll_seconds, deadline=deadline)


def month_windows(start: datetime, end: datetime, months: int) -> list[tuple[datetime, datetime]]:
    """``start``..``end`` cut at every ``months``-th month boundary; each window's end is a
    second before the next one starts (both ends are inclusive in a run)."""
    cuts = [t.to_pydatetime() for t in pd.date_range(start, end, freq=f"{months}MS", tz=UTC)
            if t > start]  # fmt: skip
    starts = [start, *cuts]
    ends = [c - timedelta(seconds=1) for c in cuts] + [end]
    return list(zip(starts, ends, strict=True))


def _utc(value: datetime | str) -> datetime:
    ts = pd.Timestamp(value)
    return (ts.tz_localize(UTC) if ts.tzinfo is None else ts.tz_convert(UTC)).to_pydatetime()


@flow(name="build-weights", log_prints=True)
def build_weights(
    repo: str,
    layers: list[str],
    project: str = "public",
    variable: str | None = None,
    grid_name: str | None = None,
    min_coverage: float = 0.9,
    poll_seconds: float = 30,
    timeout_hours: float = 4,
) -> dict[str, str]:
    """Build each layer's coverage weights on ``repo``'s grid, one run after another.

    Parameters
    ----------
    repo : str
        A registered repo (``<name>`` in ``project``, or ``public.<name>``).
    layers : list of str
        Layers whose polygons are weighted (``<name>`` or ``public.<name>``).
    project : str, default "public"
        The project the runs are in, which holds the weights datasets.
    variable, grid_name : str, optional
        The repo variable whose grid is used and the grid's name; default: the repo's.
    min_coverage : float, default 0.9
        Polygons with less of their area inside the grid are left out.

    Returns
    -------
    dict
        Each layer's run status. Fails if any didn't succeed (the rest still run).
    """
    log = get_run_logger()
    statuses: dict[str, str] = {}
    for layer in layers:
        body = {"kind": "weights", "repo": repo, "layer": layer, "variable": variable,
                "grid_name": grid_name, "min_coverage": min_coverage}  # fmt: skip
        try:
            statuses[layer] = _run(project, body, f"{layer} on {repo}", poll_seconds, timeout_hours)["status"]
        except Exception as exc:  # one layer's failure doesn't stop the rest
            log.error("%s: %s", layer, exc)
            statuses[layer] = "error"
    bad = {k: v for k, v in statuses.items() if v != "succeeded"}
    if bad:
        raise RuntimeError(f"weights runs that didn't succeed: {bad}")
    return statuses


@flow(name="compute-mean-areal", log_prints=True)
def compute_mean_areal(
    repo: str,
    variable: str,
    dataset: str,
    project: str = "public",
    start: datetime | None = None,
    end: datetime | None = None,
    num_lookback_days: int = 2,
    months_per_run: int = 1,
    unit: str | None = None,
    grid_name: str | None = None,
    min_coverage: float = 0.9,
    segment_steps: int = 365,
    poll_seconds: float = 30,
    timeout_hours: float = 8,
) -> list[dict[str, Any]]:
    """Average ``variable`` of ``repo`` over ``dataset``'s layer for a window, a run per
    ``months_per_run`` months, one after another.

    Parameters
    ----------
    repo : str
        A registered repo (``<name>`` in ``project``, or ``public.<name>``).
    variable : str
        The repo variable averaged.
    dataset : str
        The timeseries dataset written, in ``project``; its location layer needs weights on
        the repo's grid (``build_weights``).
    project : str, default "public"
        The project the runs are in.
    start, end : datetime, optional
        The window's first and last steps (a forecast's reference_time, else value_time);
        without a zone, UTC. Default: the last ``num_lookback_days`` days to now.
    num_lookback_days : int, default 2
        The window when ``start`` isn't given.
    months_per_run : int, default 1
        Calendar months a run covers: each run commits once.
    unit, grid_name, min_coverage, segment_steps
        As the run takes them (``POST .../runs``, ``kind: mean_areal``).

    Returns
    -------
    list of dict
        Each run's window, id, status and result. Stops at the first run that doesn't
        succeed; rerun from its window's start.
    """
    end = _utc(end) if end is not None else datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    start = _utc(start) if start is not None else end - timedelta(days=num_lookback_days)
    if end < start:
        raise ValueError(f"end {end} is before start {start}")
    runs = []
    for first, last in month_windows(start, end, months_per_run):
        label = f"{dataset} {first:%Y-%m-%dT%H:%M}..{last:%Y-%m-%dT%H:%M}"
        body = {"kind": "mean_areal", "repo": repo, "variable": variable, "dataset": dataset,
                "start": first.isoformat(), "end": last.isoformat(), "unit": unit, "grid_name": grid_name,
                "min_coverage": min_coverage, "segment_steps": segment_steps}  # fmt: skip
        run = _run(project, body, label, poll_seconds, timeout_hours)
        runs.append({"start": first.isoformat(), "end": last.isoformat(), "id": run["id"],
                     "status": run["status"], "result": run.get("result")})  # fmt: skip
        if run["status"] != "succeeded":
            raise RuntimeError(f"{label}: run {run['id']} {run['status']}: {run.get('error')}; "
                               f"rerun from {first.isoformat()}")  # fmt: skip
    return runs
