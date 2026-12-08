"""Refresh the series inventories of a project's timeseries (default ``public``), on demand.

The control plane refreshes an inventory after its timeseries' writes (ADR-0027 in
teehr-cloud-core); this flow forces it, e.g. ``full`` after the inventory's columns change.

A series inventory (ADR-0023 in teehr-cloud-core) says what a timeseries holds, per series and
month: rows, first and last times, members. The data availability dashboard reads it to list
the datasets with data at a location, and when.

For each timeseries, the flow makes sure it has an inventory (``PUT .../inventory``: timeseries
registered before inventories get one), then refreshes it with teehr-core: only the months that
changed since the last refresh are read again, so a dataset that didn't change costs a metadata
read. One dataset's failure doesn't stop the rest; the flow fails at the end if any did.
"""

from typing import Any

from prefect import flow, get_run_logger, runtime, task
from teehr_core.warehouse.inventory import refresh_inventory

from flows.auth import control_plane, detail
from flows.catalog import catalog


def _timeseries(namespace: str) -> list[str]:
    """The namespace's timeseries datasets, by name."""
    with control_plane() as api:
        resp = api.get(f"/v1/projects/{namespace}/datasets")
        if resp.is_error:
            raise RuntimeError(f"listing {namespace}'s datasets ({resp.status_code}): "
                               f"{detail(resp)}")  # fmt: skip
        return sorted(d["name"] for d in resp.json() if d["kind"] == "timeseries")


def _ensure(namespace: str, name: str) -> str:
    """Make sure ``name`` has its inventory; return the inventory's name."""
    with control_plane() as api:
        resp = api.put(f"/v1/projects/{namespace}/datasets/{name}/inventory")
        if resp.is_error:
            raise RuntimeError(
                f"{name}: no inventory ({resp.status_code}): {detail(resp)}"
            )
        return resp.json()["name"]


@task(task_run_name="refresh {name}")
def refresh_one(namespace: str, name: str, full: bool) -> dict[str, Any]:
    """Make sure ``name`` has an inventory and bring it up to date."""
    log = get_run_logger()
    inventory = _ensure(namespace, name)
    cat = catalog()
    result = refresh_inventory(
        cat.load_table((namespace, name)),
        cat.load_table((namespace, inventory)),
        producer=f"prefect:{runtime.flow_run.name or 'local'}",
        full=full,
        # Fresh storage credentials (and metadata for the commit) on a long first build.
        reload=lambda table: cat.load_table(table.name()),
    )
    summary = {
        "refreshed": result.refreshed,
        "months": len(result.months),
        "full": result.full,
        "series": result.series,
        "rows": result.rows,
    }
    log.info("%s: %s", name, summary)
    return summary


@flow(name="refresh-series-inventory", log_prints=True)
def refresh_series_inventory(
    namespace: str = "public",
    datasets: list[str] | None = None,
    full: bool = False,
) -> dict[str, Any]:
    """Refresh the inventories of ``datasets`` (default: every timeseries in ``namespace``).

    ``full`` reads every month again instead of only the changed ones (e.g. after the
    inventory's columns change).
    """
    log = get_run_logger()
    names = datasets or _timeseries(namespace)
    log.info("refreshing %d inventories in %s", len(names), namespace)
    done: dict[str, Any] = {}
    for name in names:
        try:
            done[name] = refresh_one(namespace, name, full)
        except Exception as exc:  # one dataset's failure doesn't stop the rest
            log.error("%s: %s", name, exc)
            done[name] = {"error": str(exc)}
    failed = sorted(n for n, d in done.items() if "error" in d)
    if failed:
        raise RuntimeError(f"inventories not refreshed: {', '.join(failed)}")
    return done
