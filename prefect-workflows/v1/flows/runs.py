"""Start control-plane runs and wait for them: what the v1 flows that call ``/runs`` share.

A project runs a few jobs at once; a run asked for while it's at that limit is refused (429)
and asked for again until one finishes. A run is then followed until it's done.
"""

import time
from typing import Any

import httpx
from prefect import get_run_logger

from flows.auth import detail

#: Run statuses that are final.
DONE = ("succeeded", "failed", "cancelled")


def start_run(
    api: httpx.Client, path: str, body: dict[str, Any], *, label: str, poll_seconds: float,
    deadline: float,
) -> httpx.Response:
    """POST ``body`` to ``path``, asking again while the project is at its job limit (429).

    Returns the response for the caller to read (a started run, or a refusal it handles);
    raises :class:`TimeoutError` once ``deadline`` (``time.monotonic()``) passes.
    """
    log = get_run_logger()
    while True:
        resp = api.post(path, json=body)
        if resp.status_code != 429:
            return resp
        if time.monotonic() > deadline:
            raise TimeoutError(f"{label}: the project stayed at its job limit: {detail(resp)}")
        log.info("%s: waiting to start: %s", label, detail(resp))
        time.sleep(poll_seconds)


def wait_run(
    api: httpx.Client, project: str, run: dict[str, Any], *, label: str, poll_seconds: float,
    deadline: float,
) -> dict[str, Any]:
    """Follow ``run`` until it's done; the run as the API last returned it."""
    log = get_run_logger()
    while run["status"] not in DONE:
        if time.monotonic() > deadline:
            raise TimeoutError(f"{label}: run {run['id']} still {run['status']}")
        time.sleep(poll_seconds)
        got = api.get(f"/v1/projects/{project}/runs/{run['id']}")
        if got.is_error:  # a blip (e.g. a control-plane restart): try again
            log.warning("%s: reading run %s: %s", label, run["id"], detail(got))
            continue
        run = got.json()
    log.info("%s: run %s %s: %s", label, run["id"], run["status"],
             run.get("result") or run.get("error"))  # fmt: skip
    return run
