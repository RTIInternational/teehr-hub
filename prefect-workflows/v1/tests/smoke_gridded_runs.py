"""Smoke test: the weights and mean areal flows against a fake control plane, in the v1 image.

    docker run --rm -v "$PWD/prefect-workflows/v1:/teehr-v1:ro" teehr-prefect-v1:test \
        python /teehr-v1/tests/smoke_gridded_runs.py
"""

import json

import httpx

import flows.gridded_runs as gr

started: list[dict] = []
polls: dict[str, int] = {}
busy = {"left": 1}  # the project is at its job limit for the first request


def handle(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    if path == "/v1/projects/public/runs" and request.method == "POST":
        if busy["left"]:
            busy["left"] -= 1
            return httpx.Response(429, json={"detail": "'public' already has 2 jobs running"})
        body = json.loads(request.content)
        if body.get("layer") == "nowhere":
            return httpx.Response(422, json={"detail": "'nowhere' is not a layer"})
        started.append(body)
        run_id = f"run-{len(started)}"
        return httpx.Response(202, json={"id": run_id, "status": "queued"})
    if path.startswith("/v1/projects/public/runs/"):
        run_id = path.rsplit("/", 1)[-1]
        polls[run_id] = polls.get(run_id, 0) + 1
        failed = started[int(run_id.split("-")[1]) - 1].get("start", "").startswith("2026-02")
        status = "running" if polls[run_id] < 2 else ("failed" if failed else "succeeded")
        return httpx.Response(200, json={"id": run_id, "status": status, "result": {"rows": 3},
                                         "error": "boom" if failed else None})
    return httpx.Response(404)


gr.control_plane = lambda: httpx.Client(base_url="http://cp", transport=httpx.MockTransport(handle))

# Weights: a run per layer, after waiting out the job limit; a refused layer fails the flow, the rest run.
try:
    gr.build_weights(repo="public.nwm31_forcing_analysis_assim", layers=["usgs_basins", "nowhere", "rfc_basins"],
                     poll_seconds=0)
    raise AssertionError("a refused layer should fail the flow")
except RuntimeError as exc:
    assert "nowhere" in str(exc) and "usgs_basins" not in str(exc), exc
assert [b["layer"] for b in started] == ["usgs_basins", "rfc_basins"], started
assert all(b["kind"] == "weights" and "variable" not in b for b in started), started  # None left out

# Mean areal: a run per month, one after another, stopping at the first that fails.
started.clear()
runs = gr.compute_mean_areal(repo="public.nwm31_forcing_analysis_assim", variable="RAINRATE",
                             dataset="nwm31_precipitation_rate_usgs_basins", start="2025-11-15",
                             end="2026-01-10T23:00", poll_seconds=0)
assert [(r["start"], r["end"]) for r in runs] == [
    ("2025-11-15T00:00:00+00:00", "2025-11-30T23:59:59+00:00"),
    ("2025-12-01T00:00:00+00:00", "2025-12-31T23:59:59+00:00"),
    ("2026-01-01T00:00:00+00:00", "2026-01-10T23:00:00+00:00"),
], runs
assert all(b["kind"] == "mean_areal" and b["segment_steps"] == 365 for b in started), started

started.clear()
try:
    gr.compute_mean_areal(repo="public.nwm31_forcing_analysis_assim", variable="RAINRATE",
                          dataset="nwm31_precipitation_rate_usgs_basins", start="2026-01-20",
                          end="2026-03-05", poll_seconds=0)
    raise AssertionError("a failed month should fail the flow")
except RuntimeError as exc:
    assert "rerun from 2026-02-01T00:00:00+00:00" in str(exc), exc
assert [b["start"][:7] for b in started] == ["2026-01", "2026-02"], started  # March never started
print("OK")
