/**
 * The NWMD dashboard's reads (v1 API): the NWM Diagnostics evaluations in the
 * `platform` project (`nwmd_*`, see teehr-hub's `evaluations/platform`) and their
 * latest runs' results. Gages, crosswalks and timeseries are `@/shared/evaluations`'.
 *
 * The results columns read here are the ones those specs name: `secondary_dataset`,
 * `lead_time_bin`, `flow`, `stat`, and `water_year` / `quarter` rolled up (the
 * `grouping` column says which: `quarter`, `water_year` or `all`).
 */

import { useQuery } from '@tanstack/react-query';

import { FOREVER, useEvaluationSources, type Source } from '@/shared/evaluations';
import type { MapMetric } from '@/shared/types/maps';
import {
  compareLeadTimeLabels,
  f,
  keys,
  quantileSuffix,
  runResults,
  runResultsDistinct,
  runResultsArrow,
  type EvaluationSpec,
  type Filter,
} from '@/shared/v1';

import type { NwmdMapFilters } from '../types/maps';
import { isNwmdMetric } from '../utils/utils';

export const PROJECT = 'platform';
const PREFIX = 'nwmd_';

/** Every NWMD evaluation's secondary datasets, from each one's latest succeeded run. */
export const useNwmdSources = () => useEvaluationSources(PROJECT, PREFIX);

export type SourceOptions = {
  waterYears: string[];
  /** Quarters (`2026-Q4`), each in the water year `getWaterYearForQuarter` gives. */
  quarters: string[];
  leadTimeBins: string[];
  flows: string[];
  stats: string[];
  metrics: MapMetric[];
  /** Each bootstrapped metric's interval columns, [low, high]. */
  intervals: Partial<Record<MapMetric, [string, string]>>;
};

/** The dashboard's metrics in a spec's first stage, and their interval columns. */
export function specMetrics(spec: EvaluationSpec) {
  const stage = spec.aggregate[0];
  const metrics = stage.metrics.filter(
    (m): m is MapMetric => typeof m === 'string' && isNwmdMetric(m)
  );
  const intervals: SourceOptions['intervals'] = {};
  if (stage.bootstrap) {
    const quantiles = stage.bootstrap.quantiles ?? [0.05, 0.95];
    const [lo, hi] = [Math.min(...quantiles), Math.max(...quantiles)].map(quantileSuffix);
    const booted = stage.bootstrap.metrics;
    for (const m of metrics) {
      if (!booted || booted.includes(m)) intervals[m] = [`${m}_${lo}`, `${m}_${hi}`];
    }
  }
  return { metrics, intervals };
}

const byFlow = (a: string, b: string) => (a === 'all' ? -1 : b === 'all' ? 1 : a.localeCompare(b));

async function loadOptions(source: Source): Promise<SourceOptions> {
  const only = f.eq('secondary_dataset', source.dataset);
  const [periods, bins] = await Promise.all([
    runResultsDistinct(PROJECT, source.runId, ['grouping', 'water_year', 'quarter'], only),
    runResultsDistinct(PROJECT, source.runId, ['lead_time_bin', 'flow', 'stat'], only),
  ]);
  const distinct = (
    rows: unknown[][],
    i: number,
    keep: (row: unknown[]) => boolean = () => true
  ) => [...new Set(rows.filter(keep).map((row) => String(row[i])))];
  const statOrder = source.spec.reduce?.stats ?? [];
  return {
    waterYears: distinct(periods.values, 1, (r) => r[0] === 'water_year')
      .sort()
      .reverse(),
    quarters: distinct(periods.values, 2, (r) => r[0] === 'quarter').sort(),
    leadTimeBins: distinct(bins.values, 0).sort(compareLeadTimeLabels),
    flows: distinct(bins.values, 1).sort(byFlow),
    stats: distinct(bins.values, 2).sort(
      (a, b) => statOrder.indexOf(a as never) - statOrder.indexOf(b as never)
    ),
    ...specMetrics(source.spec),
  };
}

/** What a source's results can be filtered to. */
export const useSourceOptions = (source: Source | undefined) =>
  useQuery({
    queryKey: [...keys.run(PROJECT, source?.runId ?? ''), 'nwmd-options', source?.dataset],
    queryFn: () => loadOptions(source!),
    enabled: !!source,
    staleTime: FOREVER,
  });

/** The period's rows: a quarter, a water year, or the whole record. */
export function periodFilter(waterYear: string | null, quarter: string | null): Filter {
  if (quarter) return f.and(f.eq('grouping', 'quarter'), f.eq('quarter', quarter))!;
  if (waterYear) return f.and(f.eq('grouping', 'water_year'), f.eq('water_year', waterYear))!;
  return f.eq('grouping', 'all');
}

/** The results rows the filters select (every lead time bin when `leadTimeBin` is null). */
export function resultsFilter(
  source: Source,
  filters: NwmdMapFilters,
  { location, leadTimeBin }: { location?: string; leadTimeBin?: string | null } = {}
): Filter {
  const bin = leadTimeBin === undefined ? filters.leadTimeBin : leadTimeBin;
  return f.and(
    f.eq('secondary_dataset', source.dataset),
    periodFilter(filters.waterYear ?? null, filters.quarter ?? null),
    f.eq('flow', filters.flow!),
    f.eq('stat', filters.stat!),
    bin ? f.eq('lead_time_bin', bin) : null,
    location ? f.eq('primary_series_key', location) : null
  )!;
}

/** The metric columns (and their intervals) to read. */
const metricColumns = (options: SourceOptions) => [
  ...options.metrics,
  ...Object.values(options.intervals).flat(),
];

/**
 * The map's results: a row per gage with every metric (so switching metric reads
 * nothing), as Arrow and without geometry: the gages' places are read once
 * (`usePrimaryLocations`), not with every selection.
 */
export const useMapResults = (
  source: Source | undefined,
  options: SourceOptions | undefined,
  filters: NwmdMapFilters,
  enabled: boolean
) => {
  const columns = options ? ['primary_series_key', ...metricColumns(options)] : [];
  const filter = source && enabled ? resultsFilter(source, filters) : undefined;
  return useQuery({
    queryKey: [...keys.results(PROJECT, source?.runId ?? '', columns, filter), 'arrow'],
    queryFn: ({ signal }) => runResultsArrow(PROJECT, source!.runId, { columns, filter, signal }),
    enabled: enabled && !!source && !!options,
    staleTime: FOREVER,
  });
};

/** One gage's results in every lead time bin. */
export const useLeadTimeResults = (
  source: Source | undefined,
  options: SourceOptions | undefined,
  filters: NwmdMapFilters,
  location: string | undefined,
  enabled: boolean
) => {
  const columns = options ? ['lead_time_bin', ...metricColumns(options)] : [];
  const filter =
    source && location && enabled
      ? resultsFilter(source, filters, { location, leadTimeBin: null })
      : undefined;
  return useQuery({
    queryKey: keys.results(PROJECT, source?.runId ?? '', columns, filter),
    queryFn: ({ signal }) => runResults(PROJECT, source!.runId, { columns, filter, signal }),
    enabled: enabled && !!filter && !!options,
    staleTime: FOREVER,
  });
};
