# Local seed

What `garden deploy` loads into a local (KinD) control plane, so a fresh cluster has data
and evaluation results to work with: `bundle/`, a seed bundle for teehr-cloud-core's
`control-plane-local-seed` (`var.localSeed` in `project.garden.yml`; the format is in
teehr-cloud-core's `control-plane/README.md`, "Seeded data").

- **Sites:** legacy's 21 development gages (CONUS, Alaska, Hawaii, Puerto Rico), the
  `usgs_gages` layer rows for them, and their NWM 3.0 and 3.1 crosswalks.
- **Forecasts:** NWM 3.1 short and medium range (member 1 and blend; CONUS, Alaska,
  Hawaii, Puerto Rico) issued 2026-10-05 to 2026-11-05: events at the Kentucky and
  Virginia gages (Oct 11-12), New York (Oct 23), Puerto Rico (Oct 31) and Hawaii (Nov 1).
- **Observations:** USGS hourly streamflow over the forecasts and water year 2010, daily
  for water year 2010, and the gages' flow percentiles (whole record).
- **Simulations:** NWM 3.0 retrospective and Penn State's differentiable models (4 of the
  gages), water year 2010.
- **Evaluations:** `platform`'s `nwmd_nwm31_short_range`, `nwmd_nwm31_short_range_alaska`,
  `nwmd_nwm31_medium_range`, `fcst_nwm31_short_range`, `fcst_nwm31_medium_range`,
  `retrospective_hourly` and `retrospective_daily`
  (`bundle/evaluations` links to `evaluations/platform`), run once.

Datasets are declared as they are on use1, values as stored (m3/s). About 1.5M rows, 3 MB.

## Refreshing it

`export.py` writes `bundle/` from use1 through the API (sites, windows and evaluations
are at its top). Sign in with the `teehr` CLI (RTIInternational/teehr, `v1` branch),
export, commit:

```
teehr auth login --api https://control-plane.teehr.rtiamanzi.org
uv run --project ../teehr --no-sync python seed/export.py
```

## A cluster seeded before

The seed leaves a dataset that's already there alone, so a cluster seeded with
teehr-cloud-core's own fixture keeps its `usgs_gages`, `usgs_inst_streamflow`,
`nwm31_short_range`, `nwm31_medium_range_mem1` and `usgs_nwm31`. Delete those (and the
`demo` project, whose evaluations read them) and deploy again, or recreate the cluster.
