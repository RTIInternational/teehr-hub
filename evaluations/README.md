# Evaluations

The evaluation specs that drive TEEHR Hub, one file per evaluation:
`<project>/<evaluation name>.yaml`. The spec format is documented in teehr-core's
[spec guide](https://github.com/RTIInternational/teehr-core/blob/main/docs/spec/README.md).

They're loaded by hand for now (platform admin):

```
teehr evaluations plan evaluations/platform/fcst_nwm31_medium_range.yaml -p platform
teehr evaluations save fcst_nwm31_medium_range evaluations/platform/fcst_nwm31_medium_range.yaml -p platform
teehr runs start fcst_nwm31_medium_range -p platform --wait
```

On use1 the saved evaluations rerun from Prefect in groups (`prefect-workflows/v1/prefect-remote.yaml`):
the live forecasts daily, the NWM 3.1 diagnostics monthly, and the NWM 3.0 and retrospective
ones by hand. Add a new spec to a group there for it to run on a schedule.

Saving an unchanged spec does nothing; a changed one saves the next version. Change a spec
here and save it again rather than editing it through the API, so this folder stays the record.

| Evaluation | Compares | Groups by |
| --- | --- | --- |
| `fcst_nwm31_short_range`, `fcst_nwm30_short_range` | NWM short range (CONUS, Alaska, Hawaii, Puerto Rico) vs USGS streamflow | gage, forecast, 6-hour lead time bin rolled up to all |
| `fcst_nwm31_medium_range`, `fcst_nwm30_medium_range` | NWM medium range member 1 and blend (CONUS, Alaska) vs USGS streamflow | as above |
| `fcst_nrds22` | NextGen Research DataStream v2.2 (CFE-NOM, LSTM; short and medium range) vs USGS streamflow | as above |
| `fcst_nwpsrfc` | NWPS River Forecast Center forecasts vs USGS streamflow | as above |
| `retrospective_hourly` | NWM 3.0 retrospective vs USGS streamflow (hourly) | gage |
| `retrospective_daily` | PSU differentiable models vs USGS daily mean streamflow | gage, model |
| `nwmd_nwm31_short_range` | NWM 3.1 short range (CONUS, Hawaii, Puerto Rico) vs USGS streamflow | gage, 6-hour lead time bin, flow level, window statistic; quarter rolled up to water year and all |
| `nwmd_nwm31_short_range_alaska` | NWM 3.1 short range Alaska vs USGS streamflow | as above, 5-hour bins |
| `nwmd_nwm31_medium_range` | NWM 3.1 medium range member 1 and blend (CONUS, Alaska) vs USGS streamflow | as above, 1-day bins |
| `nwmd_nwm30_short_range`, `_short_range_alaska`, `_medium_range` | the same for NWM 3.0 (to 2026-08-18) | as above |

The `fcst_*` evaluations feed the forecast dashboard: legacy's
`fcst_metrics_by_location` and `fcst_metrics_by_lead_time_bins` in one table, the by-location
rows being those with `lead_time_bin` `(all)` (`grouping` `all`). Lead time bins are closed
on the right as legacy's; medium range is member 1, as legacy's.

The `fcst_*` and retrospective evaluations compute count, RSR
(`root_mean_standard_deviation_ratio`), relative bias, NSE and KGE, the legacy forecast and
simulation metrics (`fcst_metrics_by_location`, `fcst_metrics_by_lead_time_bins`,
`sim_metrics_by_location`); the retrospective ones also the mean observed flow.

The `nwmd_*` evaluations replace the NWM Diagnostics table (`nwmd_metrics_by_location`):
each forecast's hours in a lead time bin are reduced to their mean, min and max, scored for
every hour and for the hours above the gage's 85th, 95th and 99th percentile, with 95%
bootstrap intervals. Their lead time bins are closed on the right (`closed: right`), as
legacy's: `(0h, 6h]` holds leads 1-6. They need `public.usgs_inst_streamflow_percentiles`
(`v1-build-usgs-streamflow-percentiles`).
