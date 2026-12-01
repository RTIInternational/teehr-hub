#!/usr/bin/env python3
"""Time the NWMD dashboard's v1 API reads against a deployment, without the UI.

Replays what the dashboard requests on first load, in the same order and with the
same parallelism (``src/features/nwmd/queries/nwmd.ts``):

1. sources: the ``nwmd_*`` evaluations, each one's latest run, its spec and its
   secondary datasets;
2. options: the filter values of the default source;
3. map: the results as Arrow without geometry, the primary dataset's series table and
   location layer with its geometry (read whole, once a session in the dashboard), and
   the crosswalk (read whole);
4. gage: one gage's lead-time results, its layer row, and a month of observations
   and forecasts.

Each request's time to first byte (about the server's time, plus one round trip)
and total time are printed, with pages, rows and bytes. Standard library only.

The token is a Keycloak access token for the deployment: sign in to its dashboards
and in devtools' Network tab right-click an API request > Copy > Copy as cURL (the
token is pulled from it; a bare token or ``Bearer <token>`` works too, but devtools
shortens long header values when shown, so copy the request). It is read from ``TEEHR_TOKEN``, else stdin when piped, else the
macOS clipboard (``pbpaste``); not from a prompt, since a terminal line holds 1024
characters and a token is longer. Access tokens are short-lived
(minutes), so copy a fresh one just before running.

Examples
--------
>>> # python3 frontend/scripts/nwmd_probe.py  (token copied to the clipboard)
>>> # pbpaste | python3 frontend/scripts/nwmd_probe.py --all-sources
>>> # python3 frontend/scripts/nwmd_probe.py --url https://control-plane.teehr.local.app.garden --insecure
"""

from __future__ import annotations

import argparse
import gzip as gzip_module
import io
import json
import os
import re
import ssl
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime

PROJECT = "platform"
PREFIX = "nwmd_"
PAGE_ROWS = 10_000
UNIT = "m3/s"
# Browsers open at most six connections per host (HTTP/1.1).
BROWSER_CONNECTIONS = 6

# src/config/dashboardDefaults.ts
PREFERRED_EVALUATION = "nwmd_nwm31_medium_range"
PREFERRED_SECONDARY = "public.nwm31_medium_range"
PREFERRED_FLOW = "all"
PREFERRED_STAT = "mean"
PREFERRED_BIN = "(0h, 24h]"
# src/features/nwmd/utils/utils.ts (NWMD_METRICS)
NWMD_METRICS = {
    "multiplicative_bias",
    "relative_median",
    "relative_minimum",
    "relative_maximum",
    "relative_standard_deviation",
    "relative_bias",
    "nash_sutcliffe_efficiency",
    "kling_gupta_efficiency",
    "pearson_correlation",
}


@dataclass
class Timing:
    """One logical read (all its pages)."""

    phase: str
    label: str
    pages: int = 0
    rows: int = 0
    nbytes: int = 0
    ttfb: list[float] = field(default_factory=list)
    total: float = 0.0
    error: str | None = None


class Probe:
    """Requests against one control plane, each timed."""

    def __init__(self, base: str, token: str, insecure: bool):
        self.base = base.rstrip("/")
        self.token = token
        self.context = ssl._create_unverified_context() if insecure else None
        self.timings: list[Timing] = []
        self.lock = threading.Lock()

    def _get(self, path: str, query: dict, accept: str, t: Timing, gzip: bool = False, raw=False):
        query = {k: v for k, v in query.items() if v is not None}
        url = f"{self.base}{path}"
        if query:
            url += "?" + urllib.parse.urlencode(query)
        request = urllib.request.Request(
            url,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Accept": accept,
                "Accept-Encoding": "gzip" if gzip else "identity",
            },
        )
        start = time.perf_counter()
        try:
            response = urllib.request.urlopen(request, context=self.context, timeout=300)
        except urllib.error.HTTPError as e:
            body = e.read().decode(errors="replace")[:300]
            if e.code == 401:
                body += "  (token expired? copy a fresh one)"
            raise RuntimeError(f"HTTP {e.code}: {body}") from None
        t.ttfb.append(time.perf_counter() - start)
        with response:
            body = response.read()
            headers = response.headers
        t.total += time.perf_counter() - start
        t.pages += 1
        t.nbytes += len(body)
        if headers.get("Content-Encoding") == "gzip":
            body = gzip_module.decompress(body)
        return (body if raw else json.loads(body)), headers

    def read(self, phase: str, label: str, fn):
        """Run ``fn(timing)``, record its timing, return its result (None on error)."""
        t = Timing(phase, label)
        try:
            return fn(t)
        except Exception as e:  # noqa: BLE001 - reported, not raised
            t.error = str(e)
            return None
        finally:
            with self.lock:
                self.timings.append(t)
            print(f"  {_row(t)}", flush=True)

    def json(self, path: str, query: dict | None = None):
        def fn(t: Timing):
            data, _ = self._get(path, query or {}, "application/json", t)
            t.rows = len(data) if isinstance(data, list) else 1
            return data

        return fn

    def paged(self, path: str, query: dict, page_rows: int = PAGE_ROWS, max_pages=None):
        """Every page of a JSON read (``rows`` + ``next_cursor``)."""

        def fn(t: Timing):
            rows, cursor = [], None
            while True:
                page, _ = self._get(
                    path,
                    {**query, "limit": page_rows, "cursor": cursor},
                    "application/json",
                    t,
                )
                rows.extend(page["rows"])
                cursor = page.get("next_cursor")
                if not cursor or t.pages == max_pages:
                    break
            t.rows = len(rows)
            return rows

        return fn

    def binary(self, path: str, query: dict, accept: str, gzip: bool = False):
        """Every page of a read in ``accept`` (Arrow, Parquet, or JSON gzipped as a
        browser asks), cursor in ``X-Next-Cursor``; its pages' bodies. Rows counted
        when pyarrow is installed (bytes are as sent: compressed when gzipped)."""

        def fn(t: Timing):
            cursor, rows, pages = None, 0, []
            while True:
                body, headers = self._get(
                    path,
                    {**query, "limit": PAGE_ROWS, "cursor": cursor},
                    accept,
                    t,
                    gzip=gzip,
                    raw=True,
                )
                rows += _count(body, accept)
                pages.append(body)
                cursor = headers.get("X-Next-Cursor") or (
                    json.loads(body).get("next_cursor") if accept == JSON else None
                )
                if not cursor:
                    break
            t.rows = rows
            return pages

        return fn

    def geojson(self, path: str, query: dict, page_rows: int = PAGE_ROWS, max_pages=None):
        """Every page of a GeoJSON read (cursor in ``X-Next-Cursor``)."""

        def fn(t: Timing):
            features, cursor = [], None
            while True:
                page, headers = self._get(
                    path,
                    {**query, "limit": page_rows, "cursor": cursor},
                    "application/geo+json",
                    t,
                )
                features.extend(page["features"])
                cursor = headers.get("X-Next-Cursor")
                if not cursor or t.pages == max_pages:
                    break
            t.rows = len(features)
            return features

        return fn


JSON = "application/json"
ARROW = "application/vnd.apache.arrow.stream"
PARQUET = "application/vnd.apache.parquet"


def _count(body: bytes, accept: str) -> int:
    """Rows in a page (0 when the format can't be read here)."""
    if accept == JSON:
        return len(json.loads(body)["rows"])
    try:
        import pyarrow.ipc
        import pyarrow.parquet
    except ImportError:
        return 0
    if accept == ARROW:
        return pyarrow.ipc.open_stream(body).read_all().num_rows
    return pyarrow.parquet.read_metadata(io.BytesIO(body)).num_rows


def _first_column(pages: list[bytes]) -> list[str]:
    """The first column's values of Arrow pages (empty without pyarrow)."""
    try:
        import pyarrow.ipc
    except ImportError:
        return []
    return [
        str(v)
        for body in pages
        for v in pyarrow.ipc.open_stream(body).read_all().column(0).to_pylist()
    ]


def _row(t: Timing) -> str:
    if t.error:
        return f"{t.phase:<8} {t.label:<58} ERROR {t.error}"
    first = f"{t.ttfb[0]:6.2f}s" if t.ttfb else "     -"
    worst = f"{max(t.ttfb):6.2f}s" if t.ttfb else "     -"
    return (
        f"{t.phase:<8} {t.label:<58} {t.pages:>3}p {t.rows:>8} rows "
        f"{t.nbytes / 1e6:7.2f} MB  ttfb {first} (max {worst})  total {t.total:6.2f}s"
    )


# Filters, as src/shared/v1/filters.ts writes them.
def lit(v: str) -> str:
    return "'" + v.replace("'", "''") + "'"


def eq(c: str, v: str) -> str:
    return f"{c} = {lit(v)}"


def all_of(*parts: str | None) -> str:
    kept = [p for p in parts if p]
    return kept[0] if len(kept) == 1 else " AND ".join(f"({p})" for p in kept)


def period_filter(water_year: str | None, quarter: str | None) -> str:
    if quarter:
        return all_of(eq("grouping", "quarter"), eq("quarter", quarter))
    if water_year:
        return all_of(eq("grouping", "water_year"), eq("water_year", water_year))
    return eq("grouping", "all")


def quantile_suffix(q: float) -> str:
    """0.025 -> ``q2_5`` (src/shared/v1/spec.ts)."""
    pct = round(q * 100, 6)
    if pct == int(pct):
        return f"q{int(pct):02d}"
    return "q" + f"{pct:g}".replace(".", "_")


def lead_hours(label: str) -> float:
    try:
        return float(label.split(",")[0].strip("( h"))
    except ValueError:
        return float("inf")


def water_year_of(quarter: str) -> str:
    year, q = quarter.split("-Q")
    return str(int(year) + 1) if q == "4" else year


def split(qualified: str) -> tuple[str, str]:
    project, _, name = qualified.partition(".")
    return project, name


def as_list(v):
    return v if isinstance(v, list) else [v]


def month_window(year: int, month: int) -> tuple[str, str]:
    start = datetime(year, month, 1, tzinfo=UTC)
    end = datetime(year + (month == 12), month % 12 + 1, 1, tzinfo=UTC)
    return start.strftime("%Y-%m-%dT%H:%M:%SZ"), end.strftime("%Y-%m-%dT%H:%M:%SZ")


def quarter_months(quarter: str) -> list[tuple[int, int]]:
    year, q = (int(x) for x in quarter.split("-Q"))
    return [(year, 3 * (q - 1) + m) for m in (1, 2, 3)]


def load_sources(p: Probe, pool: ThreadPoolExecutor) -> list[dict]:
    base = f"/v1/projects/{PROJECT}/evaluations"
    evaluations = p.read("sources", "evaluations", p.json(base)) or []
    slugs = [e["slug"] for e in evaluations if e["slug"].startswith(PREFIX)]

    def one(slug: str) -> list[dict]:
        runs = p.read("sources", f"{slug} runs", p.json(f"{base}/{slug}/runs")) or []
        run = next((r for r in runs if r["status"] == "succeeded"), None)
        if not run:
            return []
        spec_path = (
            f"{base}/{slug}/versions/{run['version']}"
            if run.get("version") is not None
            else f"{base}/{slug}"
        )
        results = f"/v1/projects/{PROJECT}/runs/{run['id']}/results/distinct"
        spec_f = pool.submit(p.read, "sources", f"{slug} spec", p.json(spec_path))
        found_f = pool.submit(
            p.read,
            "sources",
            f"{slug} secondary datasets",
            p.json(results, {"columns": "secondary_dataset"}),
        )
        spec, found = spec_f.result(), found_f.result()
        if spec is None or found is None:
            return []
        if run.get("version") is None:
            spec = spec["spec"]
        present = {str(v[0]) for v in found["values"]}
        return [
            {
                "slug": slug,
                "run": run["id"],
                "spec": spec,
                "dataset": s["dataset"],
                "filter": s.get("filter"),
            }
            for s in as_list(spec["inputs"]["secondary"])
            if "dataset" in s and s["dataset"] in present
        ]

    # Each evaluation's chain runs concurrently, as Promise.all does.
    with ThreadPoolExecutor(BROWSER_CONNECTIONS) as chains:
        sources = [s for group in chains.map(one, slugs) for s in group]
    return sorted(sources, key=lambda s: f"{s['slug']}|{s['dataset']}")


def load_options(p: Probe, pool: ThreadPoolExecutor, source: dict) -> dict | None:
    path = f"/v1/projects/{PROJECT}/runs/{source['run']}/results/distinct"
    only = eq("secondary_dataset", source["dataset"])
    periods_f = pool.submit(
        p.read,
        "options",
        "periods",
        p.json(path, {"columns": "grouping,water_year,quarter", "filter": only}),
    )
    bins_f = pool.submit(
        p.read,
        "options",
        "lead time bins, flows, stats",
        p.json(path, {"columns": "lead_time_bin,flow,stat", "filter": only}),
    )
    periods, bins = periods_f.result(), bins_f.result()
    if periods is None or bins is None:
        return None
    stage = source["spec"]["aggregate"][0]
    metrics = [m for m in stage["metrics"] if isinstance(m, str) and m in NWMD_METRICS]
    intervals = []
    boot = stage.get("bootstrap")
    if boot:
        qs = boot.get("quantiles") or [0.05, 0.95]
        lo, hi = quantile_suffix(min(qs)), quantile_suffix(max(qs))
        booted = boot.get("metrics")
        for m in metrics:
            if not booted or m in booted:
                intervals += [f"{m}_{lo}", f"{m}_{hi}"]
    pv, bv = periods["values"], bins["values"]
    return {
        "water_years": sorted({str(r[1]) for r in pv if r[0] == "water_year"}, reverse=True),
        "quarters": sorted({str(r[2]) for r in pv if r[0] == "quarter"}),
        "bins": sorted({str(r[0]) for r in bv}, key=lead_hours),
        "flows": {str(r[1]) for r in bv},
        "stats": {str(r[2]) for r in bv},
        "columns": metrics + intervals,
    }


def defaults(options: dict) -> dict:
    """The dashboard's first selections (src/features/nwmd/utils/filters.ts)."""
    wy = options["water_years"][0] if options["water_years"] else None
    quarters = [q for q in options["quarters"] if wy and water_year_of(q) == wy]

    def pick(available, preferred):
        if preferred in available:
            return preferred
        return min(available, key=lead_hours) if available else None

    return {
        "water_year": wy,
        "quarter": max(quarters) if quarters else None,
        "flow": pick(options["flows"], PREFERRED_FLOW),
        "stat": pick(options["stats"], PREFERRED_STAT),
        "bin": pick(options["bins"], PREFERRED_BIN),
    }


def results_filter(source: dict, sel: dict, location=None, all_bins=False) -> str:
    return all_of(
        eq("secondary_dataset", source["dataset"]),
        period_filter(sel["water_year"], sel["quarter"]),
        eq("flow", sel["flow"]),
        eq("stat", sel["stat"]),
        None if all_bins else eq("lead_time_bin", sel["bin"]),
        eq("primary_series_key", location) if location else None,
    )


def probe_source(p, pool, source, primary_cache, crosswalk_cache, gage=None, month=None):
    key = f"{source['slug']}|{source['dataset']}"
    print(f"\n== {key}")
    options = load_options(p, pool, source)
    if options is None:
        return
    sel = defaults(options)
    print(f"  selection: {sel}")
    results = f"/v1/projects/{PROJECT}/runs/{source['run']}/results"
    spec = source["spec"]
    primary = spec["inputs"]["primary"]["dataset"]
    relation = spec["pair"]["relation"]

    def primary_locations(t: Timing):
        project, name = split(primary)
        shown = p.json(f"/v1/projects/{project}/datasets/{name}")(t)
        ts = shown["timeseries"]
        data = f"/v1/projects/{project}/datasets/{{}}/data"
        series_f = pool.submit(
            p.read,
            "map",
            f"  series table {ts['series_table']} (whole)",
            p.paged(data.format(ts["series_table"]), {"columns": "series_key,location_key"}),
        )
        layer_f = pool.submit(
            p.read,
            "map",
            f"  layer {ts['location_layer']} (whole)",
            p.paged(data.format(ts["location_layer"]), {"columns": "location_key,name,geometry"}),
        )
        series_f.result(), layer_f.result()
        return {"project": project, "layer": ts["location_layer"]}

    def crosswalk(t: Timing):
        project, name = split(relation)
        rows = p.paged(
            f"/v1/projects/{project}/datasets/{name}/data", {"columns": "left_key,right_key"}
        )(t)
        return {r["left_key"]: r["right_key"] for r in rows}

    start = time.perf_counter()
    map_f = pool.submit(
        p.read,
        "map",
        "results, Arrow, no geometry",
        p.binary(
            results,
            {
                "columns": ",".join(["primary_series_key", *options["columns"]]),
                "filter": results_filter(source, sel),
                "geometry": "false",
            },
            ARROW,
        ),
    )
    if primary not in primary_cache:
        primary_cache[primary] = pool.submit(
            p.read, "map", f"primary dataset {primary}", primary_locations
        )
    if relation not in crosswalk_cache:
        crosswalk_cache[relation] = pool.submit(
            p.read, "map", f"crosswalk {relation} (whole)", crosswalk
        )
    keys = _first_column(map_f.result() or [])
    located = primary_cache[primary].result()
    xwalk = crosswalk_cache[relation].result() or {}
    print(f"  map ready in {time.perf_counter() - start:.2f}s ({len(keys)} gages)")

    location = gage or (keys[0] if keys else None)
    if not location:
        print("  no gage to probe: pass --gage (reading Arrow needs pyarrow)")
    if not location:
        return
    secondary_key = xwalk.get(location)
    print(f"  gage: {location} -> {secondary_key}")

    if month:
        windows = [tuple(int(x) for x in month.split("-"))]
    elif sel["quarter"]:
        # The dashboard's default month (the quarter's last), and the latest full one.
        months = quarter_months(sel["quarter"])
        now = datetime.now(UTC)
        full = [m for m in months if (m[0], m[1]) < (now.year, now.month)]
        windows = list(dict.fromkeys([months[-1], *(full[-1:] or [])]))
    else:
        windows = []

    start = time.perf_counter()
    reads = [
        pool.submit(
            p.read,
            "gage",
            "lead-time results",
            p.paged(
                results,
                {
                    "columns": ",".join(["lead_time_bin", *options["columns"]]),
                    "filter": results_filter(source, sel, location, all_bins=True),
                    "geometry": "false",
                },
            ),
        )
    ]
    if located:
        reads.append(
            pool.submit(
                p.read,
                "gage",
                "layer row",
                p.paged(
                    f"/v1/projects/{located['project']}/datasets/{located['layer']}/data",
                    {"filter": eq("location_key", location)},
                ),
            )
        )
    pp, pn = split(primary)
    sp, sn = split(source["dataset"])
    for year, mon in windows:
        lo, hi = month_window(year, mon)
        tag = f"{year}-{mon:02d}"
        reads.append(
            pool.submit(
                p.read,
                "gage",
                f"observations {tag}",
                p.paged(
                    f"/v1/projects/{pp}/datasets/{pn}/data",
                    {
                        "columns": "value_time,value",
                        "filter": all_of(
                            eq("series_key", location),
                            f"value_time >= {lit(lo)}",
                            f"value_time < {lit(hi)}",
                        ),
                        "unit": UNIT,
                    },
                ),
            )
        )
        if secondary_key:
            reads.append(
                pool.submit(
                    p.read,
                    "gage",
                    f"forecasts {tag}",
                    p.paged(
                        f"/v1/projects/{sp}/datasets/{sn}/data",
                        {
                            "columns": "reference_time,value_time,value",
                            "filter": all_of(
                                source.get("filter"),
                                eq("series_key", secondary_key),
                                f"reference_time >= {lit(lo)}",
                                f"reference_time < {lit(hi)}",
                            ),
                            "unit": UNIT,
                        },
                    ),
                )
            )
    for r in reads:
        r.result()
    print(f"  gage panels ready in {time.perf_counter() - start:.2f}s")


def read_token() -> str:
    """The token from TEEHR_TOKEN, piped stdin, or the clipboard (bare, or in a cURL)."""
    token = os.environ.get("TEEHR_TOKEN", "")
    if not token and not sys.stdin.isatty():
        token = sys.stdin.read()
    if not token:
        try:
            token = subprocess.run(["pbpaste"], capture_output=True, text=True, check=True).stdout
        except (OSError, subprocess.CalledProcessError):
            token = ""
    if "\u2026" in token:
        print(
            "the copied token is cut short (it has a '\u2026'): in devtools' Network tab,"
            " right-click an API request > Copy > Copy as cURL, and run again",
            file=sys.stderr,
        )
        return ""
    # A bare token, `Bearer <token>`, or a whole request copied as cURL.
    found = re.search(r"Bearer\s+([A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)", token)
    token = found.group(1) if found else token.strip()
    if token and not re.fullmatch(r"[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+", token):
        print("that doesn't look like a token (expected a JWT: a.b.c)", file=sys.stderr)
        return ""
    return token


def diagnose(p: Probe, pool: ThreadPoolExecutor, source: dict) -> None:
    """The map's reads one at a time (no contention), and the results read split
    into its parts: the scan alone (no geometry), then placing pages of growing size."""
    print(f"\n== diagnose {source['slug']}|{source['dataset']} (one read at a time)")
    options = load_options(p, pool, source)
    if options is None:
        return
    sel = defaults(options)
    print(f"  selection: {sel}")
    results = f"/v1/projects/{PROJECT}/runs/{source['run']}/results"
    query = {
        "columns": ",".join(["primary_series_key", *options["columns"]]),
        "filter": results_filter(source, sel),
    }
    p.read(
        "diag", "results, no geometry (scan only)", p.paged(results, {**query, "geometry": "false"})
    )
    wide = {**query, "geometry": "false"}
    for label, accept, gz in (
        ("results, no geometry, JSON gzipped (as a browser)", JSON, True),
        ("results, no geometry, Arrow", ARROW, False),
        ("results, no geometry, Parquet", PARQUET, False),
    ):
        p.read("diag", label, p.binary(results, wide, accept, gzip=gz))
    p.read(
        "diag",
        "results, key column only, no geometry",
        p.paged(results, {**query, "columns": "primary_series_key", "geometry": "false"}),
    )
    for rows in (100, 1000):
        p.read(
            "diag",
            f"results GeoJSON, first page of {rows}",
            p.geojson(results, query, page_rows=rows, max_pages=1),
        )
    p.read("diag", "results GeoJSON, whole (the map before Arrow)", p.geojson(results, query))
    project, name = split(source["spec"]["inputs"]["primary"]["dataset"])
    ts = p.read("diag", "primary dataset", p.json(f"/v1/projects/{project}/datasets/{name}"))
    if ts:
        data = f"/v1/projects/{project}/datasets/{{}}/data"
        ts = ts["timeseries"]
        p.read(
            "diag",
            "series table (whole)",
            p.paged(data.format(ts["series_table"]), {"columns": "series_key,location_key"}),
        )
        p.read(
            "diag",
            "layer, key + name (whole)",
            p.paged(data.format(ts["location_layer"]), {"columns": "location_key,name"}),
        )
        p.read(
            "diag",
            "layer, key + geometry (whole)",
            p.paged(data.format(ts["location_layer"]), {"columns": "location_key,geometry"}),
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument(
        "--url",
        default="https://control-plane.teehr.rtiamanzi.org",
        help="control plane base URL (default: %(default)s)",
    )
    parser.add_argument("--insecure", action="store_true", help="skip TLS verification")
    parser.add_argument(
        "--all-sources", action="store_true", help="probe every source, not just the default"
    )
    parser.add_argument(
        "--diagnose",
        action="store_true",
        help="time the default source's map reads one at a time, and in parts",
    )
    parser.add_argument("--gage", help="primary series key (default: the map's first gage)")
    parser.add_argument("--month", help="YYYY-MM for the timeseries reads")
    args = parser.parse_args()

    token = read_token()
    if not token:
        print(
            "no token: copy one to the clipboard, or set TEEHR_TOKEN, or pipe it in",
            file=sys.stderr,
        )
        return 2
    p = Probe(args.url, token, args.insecure)
    start = time.perf_counter()
    with ThreadPoolExecutor(BROWSER_CONNECTIONS * 2) as pool:
        print("== sources")
        sources = load_sources(p, pool)
        print(f"  sources ready in {time.perf_counter() - start:.2f}s: {len(sources)}")
        if not sources:
            print("no nwmd_* evaluation has a succeeded run", file=sys.stderr)
            return 1
        first = next(
            (
                s
                for s in sources
                if s["slug"] == PREFERRED_EVALUATION and s["dataset"] == PREFERRED_SECONDARY
            ),
            sources[0],
        )
        primary_cache: dict = {}
        crosswalk_cache: dict = {}
        if args.diagnose:
            diagnose(p, pool, first)
        for s in [] if args.diagnose else sources if args.all_sources else [first]:
            probe_source(p, pool, s, primary_cache, crosswalk_cache, args.gage, args.month)

    print(f"\ntotal {time.perf_counter() - start:.2f}s; slowest reads:")
    for t in sorted(p.timings, key=lambda t: -t.total)[:8]:
        print(f"  {_row(t)}")
    errors = [t for t in p.timings if t.error]
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
