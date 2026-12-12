"""Lay out and tidy a v1 namespace's tables (default ``public``), without Spark.

Replaces the legacy Spark flow (`workflows/maintenance/v1_table_maintenance.py`). For each
table, with teehr-core's :mod:`teehr_core.warehouse.maintain`:

1. layout properties: tables lacking the layout defaults (or holding a past one) get them;
2. sorted rewrite: each partition changed in the last ``days`` (every one when properties were
   just set, or ``days`` is None) is rewritten whole in the table's sort order, at its target file
   and row-group sizes. A partition whose last change was its own rewrite is skipped. Rows don't
   change, and a write landing meanwhile is never lost (the commit fails and the partition is
   tried again);
3. expire snapshots older than ``retention_days``, never the newest ``keep_last`` nor one a tag or
   branch names;
4. orphan files: files under the table's location no metadata refers to, older than
   ``orphan_days``. Listed, and deleted only with ``delete_orphans``.

The rewrites aren't reported to the control plane: they change no rows. Project namespaces
belong to their projects and aren't maintained here (teehr-cloud-core #237).
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from prefect import flow, get_run_logger, runtime, task
from teehr_core.warehouse.maintain import (
    delete_files,
    expire_snapshots,
    find_orphans,
    partitions_to_rewrite,
    rewrite_partition,
    set_layout_properties,
)

from flows.catalog import catalog

#: Orphans named in the log per table (the rest are counted).
LISTED_ORPHANS = 20


@task(task_run_name="maintain {namespace}.{name}")
def maintain_table(
    namespace: str,
    name: str,
    days: int | None,
    rewrite: bool,
    retention_days: int,
    keep_last: int,
    orphan_days: int,
    delete_orphans: bool,
    rows_per_chunk: int,
) -> dict[str, Any]:
    """Maintain one table; returns what was done.

    Parameters
    ----------
    namespace, name : str
        The table.
    days, rewrite, retention_days, keep_last, orphan_days, delete_orphans, rows_per_chunk
        As :func:`maintain_tables`.

    Returns
    -------
    dict
        ``properties`` set, partitions ``rewritten`` (and ``not_rewritten``, with why), snapshots
        ``expired``, and ``orphans`` with their ``orphan_bytes`` (``orphans_deleted`` when
        deleted).

    Examples
    --------
    >>> maintain_table("public", "nwm31_short_range", days=8, rewrite=True, retention_days=30,
    ...                keep_last=10, orphan_days=3, delete_orphans=False,
    ...                rows_per_chunk=5_000_000)
    """
    log = get_run_logger()
    cat = catalog()
    table = cat.load_table((namespace, name))
    now = datetime.now(UTC)
    producer = f"prefect:{runtime.flow_run.name or 'local'}"
    out: dict[str, Any] = {"properties": set_layout_properties(table)}
    if out["properties"]:
        log.info("%s: set %s", name, ", ".join(out["properties"]))

    rewritten, not_rewritten = [], {}
    if rewrite:
        # New layout properties apply to every partition, not just the changed ones.
        every = bool(out["properties"]) or days is None
        parts = partitions_to_rewrite(table, None if every else now - timedelta(days=days or 0))
        log.info("%s: %d partition(s) to rewrite", name, len(parts))
        for part in parts:
            result = rewrite_partition(
                table, part, rows_per_chunk=rows_per_chunk, producer=producer,
                reload=lambda t: cat.load_table(t.name()),
            )  # fmt: skip
            if result.rewritten:
                rewritten.append(part.label)
            else:
                not_rewritten[part.label] = result.why
        table = cat.load_table((namespace, name))
    out["rewritten"], out["not_rewritten"] = rewritten, not_rewritten

    expired = expire_snapshots(
        table, older_than=now - timedelta(days=retention_days), keep_last=keep_last
    )
    out["expired"] = len(expired)
    table = cat.load_table((namespace, name))

    orphans = find_orphans(table, older_than=now - timedelta(days=orphan_days))
    out["orphans"], out["orphan_bytes"] = len(orphans), sum(o.bytes for o in orphans)
    if orphans:
        log.info("%s: %d orphan file(s), %.2f GB%s: %s", name, len(orphans),
                 out["orphan_bytes"] / 1024**3, "" if delete_orphans else " (not deleted)",
                 ", ".join(o.path for o in orphans[:LISTED_ORPHANS])
                 + (" ..." if len(orphans) > LISTED_ORPHANS else ""))  # fmt: skip
        if delete_orphans:
            out["orphans_deleted"] = delete_files(table, orphans)
    log.info("%s: %s", name, {k: v for k, v in out.items() if v})
    return out


@flow(name="maintain-tables", log_prints=True)
def maintain_tables(
    namespace: str = "public",
    tables: list[str] | None = None,
    days: int | None = 8,
    rewrite: bool = True,
    retention_days: int = 30,
    keep_last: int = 10,
    orphan_days: int = 3,
    delete_orphans: bool = False,
    rows_per_chunk: int = 5_000_000,
) -> dict[str, Any]:
    """Lay out and tidy ``tables`` (default all) in ``namespace``.

    Parameters
    ----------
    namespace : str, default "public"
    tables : list of str, optional
        Default: every table in the namespace.
    days : int or None, default 8
        Rewrite partitions changed in that many days (None: every partition, e.g. after the
        layout defaults change).
    rewrite : bool, default True
        False: set properties, expire and find orphans only.
    retention_days : int, default 30
        Expire snapshots older than this.
    keep_last : int, default 10
        Snapshots always kept, however old.
    orphan_days : int, default 3
        Orphans are files older than this (newer ones may be a write in progress).
    delete_orphans : bool, default False
        Delete the orphans found; otherwise they're only listed.
    rows_per_chunk : int, default 5_000_000
        Rows a rewrite reads and sorts at once (memory).

    Returns
    -------
    dict
        Per table, :func:`maintain_table`'s result (or its ``error``).

    Examples
    --------
    The weekly run.

    >>> maintain_tables()

    Every partition of one table, deleting its orphans.

    >>> maintain_tables(tables=["nwm31_short_range"], days=None, delete_orphans=True)
    """
    log = get_run_logger()
    present = sorted(name for _, name in catalog().list_tables(namespace))
    unknown = sorted(set(tables or ()) - set(present))
    if unknown:
        raise ValueError(f"no table {', '.join(map(repr, unknown))} in {namespace}")
    done: dict[str, Any] = {}
    for name in tables or present:
        try:
            done[name] = maintain_table(namespace, name, days, rewrite, retention_days, keep_last,
                                        orphan_days, delete_orphans, rows_per_chunk)  # fmt: skip
        except Exception as exc:  # noqa: BLE001 - one table's failure doesn't stop the rest
            log.error("%s: %s", name, exc)
            done[name] = {"error": str(exc)}
    failed = sorted(n for n, d in done.items() if "error" in d or d.get("not_rewritten"))
    if failed:
        raise RuntimeError(f"not fully maintained: {', '.join(failed)}")
    return done
