/**
 * The retrospective dashboard's reads (v1 API): the simulation evaluations in the
 * `platform` project (`retrospective_*`, see teehr-hub's `evaluations/platform`) and
 * their latest runs' results: a row per gage and simulation (`secondary_dataset`).
 * Results are read in the person's streamflow unit: the API converts the flow metrics
 * (the mean observed flow), and the rest have no unit.
 */

import { useQueries, useQuery } from '@tanstack/react-query';

import {
  FOREVER,
  sourceMetrics,
  splitDataset,
  useEvaluationSources,
  type Source,
} from '@/shared/evaluations';
import { usePreferredUnit } from '@/shared/preferences';
import { f, keys, runResults, runResultsArrow, type Row } from '@/shared/v1';

export const PROJECT = 'platform';
const PREFIX = 'retrospective_';

/** Every retrospective evaluation's simulations, from each one's latest run. */
export const useRetrospectiveSources = () => useEvaluationSources(PROJECT, PREFIX);

/** The map's results: a row per gage with every metric. */
export const useMapResults = (source: Source | undefined) => {
  const columns = source ? ['primary_series_key', ...sourceMetrics(source)] : [];
  const filter = source ? f.eq('secondary_dataset', source.dataset) : undefined;
  const unit = usePreferredUnit('volume_flow');
  return useQuery({
    queryKey: [...keys.results(PROJECT, source?.runId ?? '', columns, filter), 'arrow', unit],
    queryFn: ({ signal }) =>
      runResultsArrow(PROJECT, source!.runId, { columns, filter, unit, signal }),
    enabled: !!source && !!unit,
    staleTime: FOREVER,
  });
};

/** A gage's metrics row, labeled for the table: its simulation (`configuration`). */
export type LocationMetricsRow = Row & { configuration: string };

/** A gage's results in every retrospective evaluation (one read per run), sorted. */
export const useLocationMetrics = (sources: Source[], location: string | undefined) => {
  const runs = [...new Map(sources.map((s) => [s.runId, s])).values()];
  const unit = usePreferredUnit('volume_flow');
  const results = useQueries({
    queries: runs.map((source) => {
      const columns = ['secondary_dataset', ...sourceMetrics(source)];
      const filter = location ? f.eq('primary_series_key', location) : undefined;
      return {
        queryKey: [...keys.results(PROJECT, source.runId, columns, filter), unit],
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          runResults(PROJECT, source.runId, { columns, filter, unit, signal }),
        enabled: !!location && !!unit,
        staleTime: FOREVER,
      };
    }),
  });
  const rows: LocationMetricsRow[] = results
    .flatMap((r) =>
      (r.data ?? []).map((row) => ({
        ...row,
        configuration: splitDataset(String(row.secondary_dataset))[1],
      }))
    )
    .sort((a, b) => a.configuration.localeCompare(b.configuration));
  return {
    rows,
    metrics: [...new Set(runs.flatMap((s) => sourceMetrics(s)))],
    isLoading: results.some((r) => r.isLoading),
    error: results.find((r) => r.error)?.error ?? null,
  };
};
