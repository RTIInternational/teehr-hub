"""Tell the control plane about a commit a flow made (ADR-0027 in teehr-cloud-core).

Flows write the catalog directly, so the control plane doesn't see their writes the way it
sees writes through its API. Each one is reported (``POST .../datasets/{d}/writes``) so the
dataset's writes list it, attributed to the flows' service account, like any other write.

A report is a record, not part of the write: the commit is already made, so a failed report
is a warning, never a failed flow.
"""

from typing import Any

from prefect import get_run_logger

from flows.auth import control_plane, detail


def report_write(
    namespace: str,
    dataset: str,
    *,
    mode: str,
    rows: int,
    snapshot_id: int | None,
    months: list[str] | None = None,
    unit: str | None = None,
    series_added: int | None = None,
    notes: list[str] | None = None,
) -> dict[str, Any] | None:
    """Report a commit to ``namespace.dataset`` to the control plane.

    Parameters
    ----------
    namespace, dataset : str
        The dataset written (the namespace is its project).
    mode : str
        ``upsert``, ``overwrite`` or ``append``.
    rows : int
        Rows written.
    snapshot_id : int or None
        The snapshot the write ended with. None (nothing committed): nothing is reported.
    months : list of str, optional
        Timeseries: the months (``YYYY-MM``, UTC) of ``value_time`` the rows fell in.
    unit : str, optional
        Timeseries: the unit the values arrived in (stored converted to the dataset's).
    series_added : int, optional
        Timeseries: new series keys the write added.
    notes : list of str, optional
        Anything else worth keeping with the write.

    Returns
    -------
    dict or None
        The write as the control plane recorded it, or None if nothing was reported.

    Examples
    --------
    After a timeseries write:

    >>> report_write("public", "usgs_inst_streamflow", mode="upsert", rows=written.rows,
    ...              snapshot_id=written.snapshot_id, months=written.months, unit=usgs.UNIT,
    ...              series_added=written.series_added)
    """
    if snapshot_id is None:
        return None
    log = get_run_logger()
    body = {"mode": mode, "rows": rows, "snapshot_id": snapshot_id, "months": months,
            "unit": unit, "series_added": series_added, "notes": notes}  # fmt: skip
    url = f"/v1/projects/{namespace}/datasets/{dataset}/writes"
    try:
        with control_plane() as api:
            resp = api.post(url, json={k: v for k, v in body.items() if v is not None})
    except Exception as exc:  # noqa: BLE001 -- the write is made; a lost report only warns
        log.warning("%s.%s: the write (snapshot %s) wasn't reported: %s", namespace, dataset,
                    snapshot_id, exc)  # fmt: skip
        return None
    if resp.is_error:
        log.warning("%s.%s: the write (snapshot %s) wasn't reported (%s): %s", namespace,
                    dataset, snapshot_id, resp.status_code, detail(resp))  # fmt: skip
        return None
    return resp.json()
