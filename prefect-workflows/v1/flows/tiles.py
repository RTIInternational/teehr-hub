"""Bring a project's layers' vector tiles up to date (ADR-0026 in teehr-cloud-core), on demand.

The control plane builds a layer's tiles after its writes (ADR-0027); this flow catches up
any that fell behind, or rebuilds them all with ``force``.

A layer's tiles are built from one snapshot of its table. An upload builds them, but layers
written another way (the rebuild notebooks, a flow's writes) fall behind until someone calls
``PUT .../datasets/{layer}/tiles``. This flow calls it for each of a project's layers: a layer
whose tiles are of its current snapshot starts nothing, so a sweep with no changes costs a few
requests. Started builds are waited for, so a failed one fails the flow.
"""

import time
from typing import Any

from prefect import flow, get_run_logger

from flows.auth import control_plane, detail

#: How long to wait for a build (a national polygon layer takes minutes), and how often to ask.
WAIT_SECONDS, POLL_SECONDS = 30 * 60, 10
ACTIVE = ("queued", "running")


def _layers(namespace: str) -> list[str]:
    """The namespace's layers, by name."""
    with control_plane() as api:
        resp = api.get(f"/v1/projects/{namespace}/datasets")
        if resp.is_error:
            raise RuntimeError(f"listing {namespace}'s datasets ({resp.status_code}): "
                               f"{detail(resp)}")  # fmt: skip
        return sorted(d["name"] for d in resp.json() if d["kind"] == "layer")


def build(namespace: str, layer: str, force: bool = False) -> dict[str, Any]:
    """Build ``layer``'s tiles if they're behind its table; returns the build as it ended
    (or as it is, if they were current)."""
    url = f"/v1/projects/{namespace}/datasets/{layer}/tiles"
    with control_plane() as api:
        resp = api.put(url, params={"force": force})
        if resp.is_error:
            raise RuntimeError(f"{layer} ({resp.status_code}): {detail(resp)}")
        out = resp.json()
        if resp.status_code == 200:
            return {**out, "started": False}
        deadline = time.monotonic() + WAIT_SECONDS
        while out["status"] in ACTIVE and time.monotonic() < deadline:
            time.sleep(POLL_SECONDS)
            got = api.get(url)
            if got.is_error:
                raise RuntimeError(f"{layer} ({got.status_code}): {detail(got)}")
            out = got.json()
    if out["status"] in ACTIVE:
        raise RuntimeError(f"{layer}: the build was still {out['status']} after "
                           f"{WAIT_SECONDS // 60} minutes")  # fmt: skip
    if out["status"] != "succeeded":
        raise RuntimeError(f"{layer}: the build {out['status']}: {out.get('error')}")
    return {**out, "started": True}


@flow(name="refresh-layer-tiles", log_prints=True)
def refresh_layer_tiles(
    namespace: str = "public",
    layers: list[str] | None = None,
    force: bool = False,
) -> dict[str, Any]:
    """Build the tiles of ``layers`` (default: every layer in ``namespace``) that are behind
    their tables.

    ``force`` rebuilds them all (e.g. after a change to how tiles are built).
    """
    log = get_run_logger()
    names = layers or _layers(namespace)
    log.info("checking the tiles of %d layers in %s", len(names), namespace)
    done: dict[str, Any] = {}
    for name in names:
        try:
            out = build(namespace, name, force)
            done[name] = {k: out.get(k) for k in ("started", "features", "bytes")}
            log.info("%s: %s", name, "built" if out["started"] else "current")
        except Exception as exc:  # one layer's failure doesn't stop the rest
            log.error("%s: %s", name, exc)
            done[name] = {"error": str(exc)}
    failed = sorted(n for n, d in done.items() if "error" in d)
    if failed:
        raise RuntimeError(f"tiles not built: {', '.join(failed)}")
    return done
