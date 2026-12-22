# v1 Prefect flows

Flows for the v1 warehouse (ADR-0019 in teehr-cloud-core), apart from the legacy flows: their
own image (`Dockerfile`: teehr-core's warehouse writer and builders, Prefect; no legacy
`teehr`, Spark or JVM), deployer job and deployments (`prefect-local.yaml`,
`prefect-remote.yaml`), on the shared `kubernetes-pool`. They act as the
`teehr-platform-automation` service account, a write member of `public` and `platform`
(ADR-0020 in teehr-cloud-core), for both table writes and control-plane calls.

- `flows/auth.py`: the flows' identity, shared by every flow: the client secret (from the
  Prefect Secret block), and `control_plane()`, an HTTP client for the control plane's API
  that renews its tokens. `flows/catalog.py`: the Polaris catalog, as the same account.
- `flows/derived.py`: build a derived dataset (percentiles, climatology, naive scale) of an
  observed timeseries. Register the dataset first:
  `teehr datasets create usgs_inst_streamflow_percentiles -p public --kind percentiles --observed usgs_inst_streamflow`.
- `flows/evaluations.py`: run a project's evaluations (default: all of `platform`, the specs in
  `evaluations/platform/`) through the control plane, one at a time, waiting for each.
  Deployed on use1 in groups (`prefect-remote.yaml`): `v1-run-platform-evaluations-daily`
  (the live forecasts), `-monthly` (NWM 3.1 diagnostics), and by hand `-nwm30` and
  `-retrospective`, whose inputs no longer grow. A new spec runs on a schedule only once it's
  added to a group. Locally, `v1-run-platform-evaluations` runs them all. Runs act as their caller, so they show
  `service-account-teehr-platform-automation` as their creator.
- `flows/inventory.py`: refresh the series inventories of `public`'s timeseries (ADR-0023 in
  teehr-cloud-core): what each holds per series and month, for the data availability dashboard.
  For each timeseries it makes sure the inventory exists (`PUT .../inventory`), then rereads
  only the months that changed since the last refresh. Deployed as
  `v1-refresh-series-inventory` (every 6 hours on use1, by hand on KinD).
- `flows/tiles.py`: keep the vector tiles of `public`'s layers current (ADR-0026 in
  teehr-cloud-core). Layers written outside an upload (the rebuild notebooks, flows) fall
  behind their tiles; this calls `PUT .../tiles` for each layer, which builds only those
  behind, and waits for the builds. Deployed as `v1-refresh-layer-tiles` (daily on use1, by
  hand on KinD); `force` rebuilds every layer's.
- `flows/write.py`: `write_rows`, the one write path for every ingest. A teehr-core source
  (`teehr_core.fetch.*`) fetches however suits it but returns v1 timeseries rows in its `UNIT`;
  `write_rows` drops non-key columns the dataset lacks, joins batches into commits, logs each,
  and writes them with teehr-core's `write_timeseries` (new series added to the series table).
  A new source's flow picks its locations and window, calls the source, then `write_rows`.
- `flows/ingest_usgs.py`: ingest USGS streamflow into `public.usgs_inst_streamflow` for the gages
  of its location layer (or given `sites`), with teehr-core's fetch and writer; the template
  for v1 ingests. Deployed as `v1-ingest-usgs-streamflow` (twice daily on use1), and, with
  `service: dv`, as `v1-ingest-usgs-daily-streamflow` into `public.usgs_daily_streamflow`
  (daily means; once a day, the last week).
  Uses the `api-usgs-pat` Secret block when there is one. At sites with several discharge
  time series, teehr-core's `choose_series` ranks them from the USGS's metadata, with the
  flow's `PINS` first, and keeps the best one covering each time.
- `flows/ingest_usgs.py:backfill_usgs_streamflow`: fill a USGS dataset's whole record from the
  USGS bulk Parquet files (staged by month, each month written whole, replacing it), then top up
  from the API where the files end. Deployed as `v1-backfill-usgs-streamflow`, run by hand: for
  a rebuild, or to reload months USGS has since approved.
- `flows/ingest_nwm.py`: ingest NWM operational streamflow (`channel_rt`, from NOAA's GCS bucket)
  at the gages' reaches, one dataset per configuration with legacy's names (`nwm31_short_range`,
  `nwm31_medium_range` for `medium_range_mem1`, ...), sharing one series table. Reaches are the
  `usgs_nwm31` crosswalk's for the gages in the configuration's domain (their `state_name`, as
  legacy). Deployed as `v1-ingest-nwm-<configuration>` (twice daily on legacy's times, each run from the dataset's latest cycle).
- `flows/ingest_gridded.py`: the gridded ingests (Icechunk repos of NWM forcing and the GEFS v12
  reforecast) and their map overviews, on teehr-icechunk's v1 line, in their own image
  (`teehr-prefect-v1-icechunk`: this `Dockerfile` with `TEEHR_ICECHUNK_VERSION`, project.garden.yml's
  `teehrIcechunkVersion`). Deployed as `v1-*` for the NWM 3.1 repos still being updated (finished
  repos keep legacy's deployments), plus the GEFS reforecast on KinD only; `flows/gridded_inputs.py`
  holds their inputs and sources. Repos keep legacy's layout and `teehr:*` attributes, so legacy
  readers read what v1 writes. On KinD they write their own copies (`icechunk-ingests-v1`), side by
  side with legacy's; on use1 one writer per repo: pause a repo's legacy deployment, then turn on its
  `v1-` schedule.
- `flows/ingest_geoglows.py`: ingest GEOGLOWS v2 high-res streamflow forecasts (member 52:
  hourly, 10 days; GEOGLOWS' public S3 zarrs) into `geoglows_v2_high_res` at the rivers of the
  `usgs_geoglows_v2` crosswalk's gages. Each forecast is read and written whole (one commit),
  so a run starts after the dataset's latest; `start`/`end` re-read a window (a backfill).
  Deployed as `v1-ingest-geoglows-high-res` (12 and 18 UTC on use1). Set up by
  `warehouse/remote/08_geoglows/01_register_geoglows.ipynb`.
- `tests/smoke_derived.py`: the flow against a throwaway local catalog, in the image.
- `tests/smoke_evaluations.py`: the run-evaluations flow against a fake control plane.
- `tests/smoke_inventory.py`: the series-inventory flow against a throwaway local catalog and a fake control plane.
- `tests/smoke_tiles.py`: the layer-tiles flow against a fake control plane.
- `tests/smoke_ingest_usgs.py`: the USGS ingest flow against a throwaway local catalog and a fake API.
- `tests/smoke_ingest_nwm.py`: the NWM ingest flow against a throwaway local catalog and a fake GCS.
- `tests/smoke_ingest_geoglows.py`: the GEOGLOWS ingest flow against a throwaway local catalog and a fake S3.
- `tests/smoke_ingest_gridded.py`: the gridded ingest flows on local repos and NWM-like files, in this
  process and fanned out as child runs; every gridded deployment's parameters validate.

## Credentials

The client's secret is `automation-client-secret` in `control-plane-secrets` (remote: in
`REMOTE_SECRETS`). The Keycloak bootstrap sets it on the client, and `load-secrets` copies it
into the Prefect Secret block `teehr-platform-automation-secret`, which the flows load (so it
isn't in the deployments' job variables). After changing it, redeploy both. Its write membership is the control plane's `SYSTEM_PROJECT_WRITERS`, restored on
every restart.

The image's teehr-core commit is `teehrCoreVersion` in `project.garden.yml` (a var change
needs `garden deploy prefect-v1-workflow-deploy --force`).
