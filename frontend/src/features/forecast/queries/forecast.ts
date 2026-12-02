/**
 * The forecast dashboard's reads (v1 API): the forecast evaluations in the `platform`
 * project (`fcst_*`, see teehr-hub's `evaluations/platform`) and their latest runs'
 * results. Each has a row per gage, forecast (`secondary_dataset`) and lead time bin,
 * and one over every lead time (`lead_time_bin` `(all)`, `grouping` `all`).
 */

import { useQueries, useQuery } from '@tanstack/react-query';

import { FOREVER, splitDataset, useEvaluationSources, type Source } from '@/shared/evaluations';
import type { MapMetric } from '@/shared/types/maps';
import { isMapMetric } from '@/shared/utils/mapMetrics';
import {
  ALL,
  compareLeadTimeLabels,
  f,
  keys,
  runResults,
  runResultsArrow,
  type EvaluationSpec,
  type Row,
} from '@/shared/v1';

export const PROJECT = 'platform';
const PREFIX = 'fcst_';

/** Every forecast evaluation's secondary datasets, from each one's latest run. */
export const useForecastSources = () => useEvaluationSources(PROJECT, PREFIX);

/** The metrics a spec's first stage computes (those a map can color first). */
export function specMetrics(spec: EvaluationSpec): string[] {
  const metrics = spec.aggregate[0].metrics.filter((m): m is string => typeof m === 'string');
  return [...metrics.filter(isMapMetric), ...metrics.filter((m) => !isMapMetric(m))];
}

export const mapMetrics = (spec: EvaluationSpec | undefined): MapMetric[] =>
  spec ? specMetrics(spec).filter(isMapMetric) : [];

/** The map's results: a row per gage over every lead time, with every metric. */
export const useMapResults = (source: Source | undefined) => {
  const columns = source ? ['primary_series_key', ...specMetrics(source.spec)] : [];
  const filter = source
    ? f.and(f.eq('secondary_dataset', source.dataset), f.eq('lead_time_bin', ALL))
    : undefined;
  return useQuery({
    queryKey: [...keys.results(PROJECT, source?.runId ?? '', columns, filter), 'arrow'],
    queryFn: ({ signal }) => runResultsArrow(PROJECT, source!.runId, { columns, filter, signal }),
    enabled: !!source,
    staleTime: FOREVER,
  });
};

/** A gage's metrics row, labeled for the table: its forecast (`configuration`). */
export type LocationMetricsRow = Row & { configuration: string; lead_time_bin: string };

/**
 * A gage's results in every forecast evaluation (one read per run), every forecast and
 * lead time bin: `overall` (over every lead time) and `byLeadTime`, sorted.
 */
export const useLocationMetrics = (sources: Source[], location: string | undefined) => {
  const runs = [...new Map(sources.map((s) => [s.runId, s])).values()];
  const results = useQueries({
    queries: runs.map((source) => {
      const columns = ['secondary_dataset', 'lead_time_bin', ...specMetrics(source.spec)];
      const filter = location ? f.eq('primary_series_key', location) : undefined;
      return {
        queryKey: keys.results(PROJECT, source.runId, columns, filter),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          runResults(PROJECT, source.runId, { columns, filter, signal }),
        enabled: !!location,
        staleTime: FOREVER,
      };
    }),
  });
  const rows: LocationMetricsRow[] = results.flatMap((r) =>
    (r.data ?? []).map((row) => ({
      ...row,
      configuration: splitDataset(String(row.secondary_dataset))[1],
      lead_time_bin: String(row.lead_time_bin),
    }))
  );
  const byName = (a: LocationMetricsRow, b: LocationMetricsRow) =>
    a.configuration.localeCompare(b.configuration);
  const metrics = [...new Set(runs.flatMap((s) => specMetrics(s.spec)))];
  return {
    overall: rows.filter((r) => r.lead_time_bin === ALL).sort(byName),
    byLeadTime: rows
      .filter((r) => r.lead_time_bin !== ALL)
      .sort((a, b) => byName(a, b) || compareLeadTimeLabels(a.lead_time_bin, b.lead_time_bin)),
    metrics,
    isLoading: results.some((r) => r.isLoading),
    error: results.find((r) => r.error)?.error ?? null,
  };
};
