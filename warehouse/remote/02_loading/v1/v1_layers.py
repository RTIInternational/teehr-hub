"""Helpers for the v1 layer load notebooks in this folder: control plane calls, registering a
layer, writing its rows, and the hydrofabric's network topology.

Layers are written through the control plane API, which fills geometry, its bounds and
geometry_hash (teehr-core's prepare_layer), reports each write, and builds the layer's tiles once
the writes settle (ADR-0026, ADR-0027).
"""

import io
import os

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import pyogrio
import requests
import shapely

# The control plane API, from inside the cluster. From outside (CONTROL_PLANE_URL):
# https://control-plane.teehr.rtiamanzi.org (use1), https://control-plane.teehr.local.app.garden
# (KinD).
CONTROL_PLANE = os.environ.get(
    "CONTROL_PLANE_URL", "http://teehr-control-plane.teehr-hub.svc.cluster.local:8000"
)
VERIFY_TLS = "local.app.garden" not in CONTROL_PLANE  # KinD's certificate is self-signed
PARQUET = "application/vnd.apache.parquet"
#: WKB bytes per request; Parquet-compressed, this stays well under the API's 64 MiB.
REQUEST_BYTES = 40 * 1024**2
#: Seconds a request may take.
REQUEST_TIMEOUT = 600
#: Columns every layer has; a layer's other columns are its attributes.
LAYER_COLUMNS = {"location_key", "name", "geometry", "bbox_xmin", "bbox_ymin", "bbox_xmax",
                 "bbox_ymax", "geometry_hash"}
#: A layer's tile settings, as the control plane shows them when none are set.
TILE_DEFAULTS = {"min_zoom": None, "max_zoom": None, "attributes": [], "keep_all": False}
ARROW_TYPES = {"string": pa.string(), "int32": pa.int32(), "int64": pa.int64(),
               "float32": pa.float32(), "float64": pa.float64(), "boolean": pa.bool_(),
               "date": pa.date32()}

_api = requests.Session()
_api.verify = VERIFY_TLS


def access_token():
    """Your access token, fresh for each request (JupyterHub sets it): the control plane commits
    a write with it, after checking the geometry."""
    try:
        from teehr.utils.keycloak_auth import refresh_user_token_from_env
    except ImportError:  # a kernel without the helper: the token as JupyterHub set it
        return os.environ["POLARIS_USER_TOKEN"]
    access, _refresh = refresh_user_token_from_env(refresh_window_seconds=REQUEST_TIMEOUT)
    return access


def call(method, path, **kwargs):
    """A control plane request, as you; raises on errors other than 404."""
    resp = _api.request(method, f"{CONTROL_PLANE}/v1{path}", timeout=REQUEST_TIMEOUT,
                        headers={"Authorization": f"Bearer {access_token()}",
                                 **kwargs.pop("headers", {})}, **kwargs)
    if resp.status_code >= 400 and resp.status_code != 404:
        raise RuntimeError(f"{method} {path}: HTTP {resp.status_code}: {resp.text[:1000]}")
    return resp


def check_access():
    me = call("GET", "/projects/public").json()
    print(f"public: {me['status']}; your role there: {me.get('my_role')}")


def register_layer(layer, source, description, attributes, tile_settings=None):
    """Register ``public.<layer>`` with ``attributes`` (dicts of name, type, doc) and its
    ``tile_settings`` (how its vector tiles are built; None: by geometry), or check an
    existing one has those attributes and give it those tile settings."""
    got = call("GET", f"/projects/public/datasets/{layer}")
    if got.status_code == 404:
        body = {"type": "layer", "name": layer, "source": source, "description": description,
                "attributes": attributes}
        call("POST", "/projects/public/datasets",
             json=body | ({"tile_settings": tile_settings} if tile_settings else {}))
        print(f"public.{layer}: registered")
        return
    have = {c["name"]: c["type"] for c in got.json()["columns"]}
    differ = [a["name"] for a in attributes if have.get(a["name"]) != a["type"]]
    assert not differ, (f"public.{layer}'s columns differ ({differ}): delete and re-register "
                        "it (once nothing refers to it)")
    assert "geometry_hash" in have, f"public.{layer} has no geometry_hash: re-register it"
    print(f"public.{layer}: exists, columns match")
    wanted = None if tile_settings is None else {**TILE_DEFAULTS, **tile_settings}
    if got.json()["layer"].get("tile_settings") != wanted:
        call("PATCH", f"/projects/public/datasets/{layer}", json={"tile_settings": wanted})
        print(f"public.{layer}: tile settings now {wanted} (its next build uses them)")


def read_layer(layer, columns):
    """``public.<layer>``'s rows (the columns asked for), every page, as one DataFrame."""
    pages, cursor = [], None
    while True:
        params = {"columns": ",".join(columns), "limit": 1_000_000}
        if cursor:
            params["cursor"] = cursor
        resp = call("GET", f"/projects/public/datasets/{layer}/data", params=params,
                    headers={"Accept": PARQUET})
        pages.append(pq.read_table(io.BytesIO(resp.content)).to_pandas())
        cursor = resp.headers.get("X-Next-Cursor")
        if not cursor:
            return pd.concat(pages, ignore_index=True)


def in_4326(gdf, key_column):
    """``gdf`` in EPSG:4326, its invalid polygons made valid (polygons only, as the control
    plane refuses invalid geometry); says which."""
    gdf = gdf.to_crs("EPSG:4326")
    invalid = ~gdf.is_valid
    if invalid.any():
        keys = gdf.loc[invalid, key_column].tolist()
        print(f"made {len(keys)} geometries valid: {keys[:20]}{' ...' if len(keys) > 20 else ''}")
        gdf.loc[invalid, "geometry"] = shapely.make_valid(
            gdf.geometry[invalid].values, method="structure", keep_collapsed=False)
    return gdf


def layer_table(gdf, attributes):
    """A layer's rows as Arrow: ``location_key``, ``name``, the geometry as WKB, then
    ``attributes`` (dicts of name and type), from columns of those names in ``gdf``."""
    schema = pa.schema([("location_key", pa.string()), ("name", pa.string()),
                        ("geometry", pa.binary()),
                        *((a["name"], ARROW_TYPES[a["type"]]) for a in attributes)])
    df = pd.DataFrame(gdf.drop(columns="geometry"))
    df["geometry"] = shapely.to_wkb(gdf.geometry.values, output_dimension=2)
    return pa.Table.from_pandas(df[schema.names], schema=schema, preserve_index=False)


def write_layer(layer, table, filter=None):
    """Write ``table`` to ``public.<layer>`` in requests of up to REQUEST_BYTES of WKB: the
    first replaces the rows matching ``filter`` (None: the whole layer), the rest upsert."""
    if table.num_rows == 0:
        raise ValueError(f"{layer}{f' ({filter})' if filter else ''}: no rows to write; the API "
                         "can't remove rows, so rerun the whole layer to drop them")
    sizes = pc.binary_length(table["geometry"]).to_numpy()
    batch = np.cumsum(sizes) // REQUEST_BYTES
    for i, b in enumerate(np.unique(batch)):
        idx = np.flatnonzero(batch == b)
        params = {"mode": "upsert"}
        if i == 0:
            params = {"mode": "overwrite", **({"filter": filter} if filter else {})}
        sink = io.BytesIO()
        pq.write_table(table.slice(idx[0], len(idx)), sink, compression="zstd")
        out = call("POST", f"/projects/public/datasets/{layer}/data", params=params,
                   data=sink.getvalue(), headers={"Content-Type": PARQUET}).json()
        print(f"{layer}{f' ({filter})' if filter else ''}: {out['mode']} {out['rows']:,} rows")


# The hydrofabric's network topology (click to delineate).

#: Topology attributes on a hydrofabric divides layer: (name, type, doc).
TOPOLOGY = [
    ("mainstem", "float64", "Its flowpath's mainstem ID (flowpaths layer)"),
    ("hydroseq", "int64", "Its flowpath's hydrologic sequence (flowpaths layer)"),
    ("downstream_location_key", "string", "The divide downstream; null at an outlet"),
    ("nested_set_left", "int32", "Its index in a walk up the network from the outlets"),
    ("nested_set_right", "int32", "The last index upstream of it: upstream divides (it "
                                  "included) have nested_set_left from its nested_set_left "
                                  "to this"),
]


def downstream_divides(divides, nexus):
    """Each divide's downstream divide: divide toid -> nexus -> its toid, a flowpath wb-<n>
    -> divide cat-<n>; null at an outlet (wb-0)."""
    nexus_to = dict(zip(nexus["id"], nexus["toid"]))
    to = divides["toid"].map(nexus_to)
    return to.str.replace("wb-", "cat-", regex=False).where(to != "wb-0")


def nested_sets(keys, down):
    """Each divide's (left, right): its index in a depth-first walk up from the outlets, and
    the last index upstream of it. Divides not reached from an outlet get none."""
    keys = pd.Index(keys)
    n = len(keys)
    parent = keys.get_indexer(down.fillna(""))  # -1: an outlet
    order = np.argsort(parent, kind="stable")  # children grouped by parent
    first = np.searchsorted(parent[order], np.arange(n))
    last = np.searchsorted(parent[order], np.arange(n), side="right")
    left = np.full(n, -1, np.int64)
    right = np.full(n, -1, np.int64)
    k = 0
    for root in np.flatnonzero(parent < 0):
        stack = [(root, False)]
        while stack:
            v, done = stack.pop()
            if done:
                right[v] = k - 1
                continue
            left[v] = k
            k += 1
            stack.append((v, True))
            stack.extend((c, False) for c in order[first[v]:last[v]])
    unreached = left < 0
    return (pd.Series(left, dtype="Int32").mask(unreached),
            pd.Series(right, dtype="Int32").mask(unreached))


def divide_attributes(gpkg, divide_columns):
    """A hydrofabric gpkg's divides (``divide_columns``, read without geometry) with their
    flowpath's mainstem and hydroseq and the topology, indexed by divide_id."""
    def read(layer, columns):
        return pyogrio.read_dataframe(gpkg, layer=layer, columns=columns, read_geometry=False,
                                      use_arrow=True)

    divides = read("divides", ["divide_id", *divide_columns])
    nexus = read("nexus", ["id", "toid"])
    flowpaths = read("flowpaths", ["id", "mainstem", "hydroseq"])
    attrs = divides.merge(flowpaths, on="id", how="left")
    attrs["downstream_location_key"] = downstream_divides(divides, nexus).to_numpy()
    left, right = nested_sets(attrs["divide_id"], attrs["downstream_location_key"])
    attrs["nested_set_left"], attrs["nested_set_right"] = left.to_numpy(), right.to_numpy()
    return attrs.set_index("divide_id")
