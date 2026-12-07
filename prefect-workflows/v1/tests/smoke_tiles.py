"""Smoke test: the layer-tiles flow against a fake control plane, in the v1 image.

    docker build --build-arg TEEHR_CORE_VERSION=<commit> -t teehr-prefect-v1:test prefect-workflows/v1
    docker run --rm -v "$PWD/prefect-workflows/v1/tests:/smoke:ro" teehr-prefect-v1:test \
        python /smoke/smoke_tiles.py
"""

import httpx

import flows.tiles as tiles

tiles.POLL_SECONDS = 0
# usgs_gages' tiles are current; basins' are behind (a build runs, polled twice); reaches'
# build fails.
polls = {"basins": ["queued", "running", "succeeded"], "reaches": ["running", "failed"]}
puts = []


def build(name, status):
    done = status == "succeeded"
    return {"id": f"b-{name}", "status": status, "features": 3 if done else None,
            "bytes": 1000 if done else None, "error": "out of memory" if status == "failed"
            else None, "current": done}  # fmt: skip


def handle(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    if request.method == "GET" and path == "/v1/projects/public/datasets":
        return httpx.Response(200, json=[
            {"name": "usgs_gages", "kind": "layer"},
            {"name": "basins", "kind": "layer"},
            {"name": "reaches", "kind": "layer"},
            {"name": "usgs_inst_streamflow", "kind": "timeseries"},
        ])  # fmt: skip
    name = path.split("/")[-2]
    if request.method == "PUT" and path.endswith("/tiles"):
        puts.append((name, request.url.params.get("force")))
        if name == "usgs_gages" and request.url.params.get("force") != "true":
            return httpx.Response(200, json=build(name, "succeeded"))
        return httpx.Response(202, json=build(name, "queued"))
    if request.method == "GET" and path.endswith("/tiles"):
        return httpx.Response(200, json=build(name, polls[name].pop(0)))
    return httpx.Response(404, json={"detail": f"no {request.method} {path}"})


tiles.control_plane = lambda: httpx.Client(
    base_url="http://cp", transport=httpx.MockTransport(handle)
)

try:
    tiles.refresh_layer_tiles()
    raise AssertionError("a failed build should fail the flow")
except RuntimeError as exc:
    assert "reaches" in str(exc) and "basins" not in str(exc), exc
assert [n for n, _ in puts] == ["basins", "reaches", "usgs_gages"], puts
assert polls == {"basins": [], "reaches": []}, polls

puts.clear()
done = tiles.refresh_layer_tiles(layers=["usgs_gages"])
assert done == {"usgs_gages": {"started": False, "features": 3, "bytes": 1000}}, done
polls["usgs_gages"] = ["succeeded"]
done = tiles.refresh_layer_tiles(layers=["usgs_gages"], force=True)
assert done["usgs_gages"]["started"] and puts[-1] == ("usgs_gages", "true"), (
    done,
    puts,
)
print("OK")
