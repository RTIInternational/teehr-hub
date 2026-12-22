"""Keep the control plane's repo registry current (teehr-cloud-core ADR-0021).

Each Icechunk repo gridded runs read has an entry in the control plane: where it is, its grid,
variables and the steps written (``/v1/projects/{ns}/repos``). A commit is reported with what the
repo holds after it (``POST .../repos/{repo}/writes``), which keeps the entry current; a repo
with no entry is registered first. Like dataset write reports, a failed report is a warning,
never a failed flow.

Only repos under the prefix xpublish-api serves (``ICECHUNK_PREFIX``) are registered, as those
are the ones runs read; copies elsewhere (e.g. the v1 ingests' comparison copies) aren't.

- ``report_repo``: report a commit; called by the ingest after it writes.
- ``sync_repos``: register repos by name and refresh every registered one from the repo itself,
  for repos other writers change (the legacy ingests) and ones no ingest writes any more.
"""

import os
from typing import Any

import icechunk as ic
import pandas as pd
from prefect import flow, get_run_logger
from teehr_icechunk import grid_utils as gu
from teehr_icechunk import read

from flows.auth import control_plane, detail

#: The project the platform's repos are registered in.
PLATFORM = "public"


def served_prefix() -> str:
    """The prefix whose repos runs read: xpublish-api's (``ICECHUNK_PREFIX``)."""
    return os.environ.get("ICECHUNK_PREFIX", "")


def _time(value) -> str | None:
    return None if value is None else pd.Timestamp(value).isoformat()


def repo_state(repo: ic.Repository) -> dict[str, Any]:
    """What ``repo`` holds on main, as the registry takes it (metadata and coordinates only)."""
    info = read.repo_info(repo.readonly_session(branch="main").store)
    return {
        "grid_name": info.spec.grid_name, "append_dim": info.spec.append_dim,
        "time_step": info.time_step,
        "variables": [{"name": v.name, "dims": list(v.dims), "units": v.units,
                       "long_name": v.long_name} for v in info.variables],
        "first_step": _time(info.first), "last_step": _time(info.last),
    }  # fmt: skip


def report_repo(
    namespace: str,
    name: str,
    location: str,
    repo: ic.Repository,
    *,
    mode: str,
    first_step=None,
    last_step=None,
    notes: list[str] | None = None,
) -> dict[str, Any] | None:
    """Report ``repo``'s latest commit on main to the registry, registering it if it has no entry.

    Parameters
    ----------
    namespace : str
        The project the repo is registered in (``public`` for the platform's).
    name, location : str
        The repo's name and storage (``s3://<bucket>/<prefix>/<name>``).
    repo : icechunk.Repository
        The repo, read for what it holds and its snapshot.
    mode : str
        ``append``, ``upsert`` or ``overwrite``.
    first_step, last_step : datetime-like, optional
        The first and last step the commit wrote.
    notes : list of str, optional
        Anything else worth keeping with the write.

    Returns
    -------
    dict or None
        The write as the control plane recorded it, or None if it wasn't reported.

    Examples
    --------
    >>> report_repo("public", "nwm31_forcing_analysis_assim",
    ...             "s3://bucket/icechunk/nwm31_forcing_analysis_assim", repo, mode="upsert",
    ...             first_step=start, last_step=end)
    """
    log = get_run_logger()
    url = f"/v1/projects/{namespace}/repos"
    try:
        state = repo_state(repo)
        body = {"mode": mode, "snapshot_id": repo.lookup_branch("main"),
                "first_step": _time(first_step), "last_step": _time(last_step),
                "notes": notes, "state": state}  # fmt: skip
        body = {k: v for k, v in body.items() if v is not None}
        with control_plane() as api:
            resp = api.post(f"{url}/{name}/writes", json=body)
            if resp.status_code == 404:
                entry = {"name": name, "location": location, **state}
                registered = api.post(url, json=entry)
                if registered.is_error and registered.status_code != 409:
                    resp = registered
                else:
                    log.info("registered %s.%s (%s)", namespace, name, location)
                    resp = api.post(f"{url}/{name}/writes", json=body)
    except Exception as exc:  # noqa: BLE001 -- the commit is made; a lost report only warns
        log.warning("%s.%s: the commit wasn't reported: %s", namespace, name, exc)
        return None
    if resp.is_error:
        log.warning("%s.%s: the commit wasn't reported (%s): %s", namespace, name,
                    resp.status_code, detail(resp))  # fmt: skip
        return None
    return resp.json()


def open_served(bucket: str, prefix: str, name: str, **s3_storage_kwargs) -> ic.Repository:
    """A repo under ``bucket``/``prefix``, opened to read its metadata."""
    storage = gu.build_icechunk_s3_storage(bucket, f"{prefix}/{name}",
                                           **(s3_storage_kwargs or {"from_env": True}))  # fmt: skip
    return read.open_repo(storage)


@flow(flow_run_name="sync-repos")
def sync_repos(
    names: list[str] | None = None,
    namespace: str = PLATFORM,
    bucket: str = os.getenv("ICECHUNK_BUCKET", ""),
    prefix: str = served_prefix(),
) -> None:
    """Register repos by name and refresh every registered one from the repo itself.

    Each repo's latest snapshot on main is reported as a write (once: the control plane keeps a
    snapshot's first report), with what the repo holds, so entries stay current for repos the v1
    ingests don't write: the legacy ingests' and finished ones (NWM retrospectives, the GEFS
    reforecast).

    Parameters
    ----------
    names : list of str, optional
        Repos under ``prefix`` to register if they have no entry yet.
    namespace : str, default "public"
        The project they're registered in.
    bucket, prefix : str
        Where the repos are: the bucket and the prefix xpublish-api serves.
    """
    log = get_run_logger()
    with control_plane() as api:
        resp = api.get(f"/v1/projects/{namespace}/repos")
    if resp.is_error:
        raise RuntimeError(f"listing {namespace}'s repos ({resp.status_code}): {detail(resp)}")
    registered = {r["name"]: r["location"] for r in resp.json()}
    for name in names or []:
        registered.setdefault(name, f"s3://{bucket}/{prefix}/{name}")
    for name, location in sorted(registered.items()):
        where = location.removeprefix("s3://")
        repo_bucket, _, path = where.partition("/")
        repo_prefix, _, repo_name = path.rpartition("/")
        try:
            repo = open_served(repo_bucket, repo_prefix, repo_name)
        except Exception as exc:  # noqa: BLE001 -- one unreadable repo doesn't stop the rest
            log.warning("%s.%s: can't open %s: %s", namespace, name, location, exc)
            continue
        report_repo(namespace, name, location, repo, mode="upsert", notes=["synced from the repo"])
