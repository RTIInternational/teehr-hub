/**
 * The NWMD dashboard's reads (v1 API): the NWM Diagnostics evaluations in the
 * `platform` project (`nwmd_*`, see teehr-hub's `evaluations/platform`), their latest
 * runs' results, and the data behind them (gages, crosswalk, timeseries).
 *
 * The results columns read here are the ones those specs name: `secondary_dataset`,
 * `lead_time_bin`, `flow`, `stat`, and `water_year` / `quarter` rolled up (the
 * `grouping` column says which: `quarter`, `water_year` or `all`).
 */

import { useQuery } from '@tanstack/react-query';
import type { Geometry } from 'geojson';

import type { MapMetric } from '@/shared/types/maps';
import type { Timeseries } from '@/shared/types/timeseries';
import {
  api,
  call,
  compareLeadTimeLabels,
  datasetRows,
  f,
  keys,
  latestRun,
  quantileSuffix,
  runResults,
  runResultsDistinct,
  runResultsArrow,
  type EvaluationSpec,
  type Filter,
  type Row,
} from '@/shared/v1';

import type { NwmdMapFilters } from '../types/maps';
import { isNwmdMetric } from '../utils/utils';

export const PROJECT = 'platform';
const PREFIX = 'nwmd_';
/** Run results don't change: cache them for the session. */
const FOREVER = Infinity;

/** One secondary dataset of an NWMD evaluation's latest run: what the map shows. */
export type Source = {
  key: string;
  slug: string;
  runId: string;
  spec: EvaluationSpec;
  /** The secondary dataset, `project.name` (the `secondary_dataset` values). */
  dataset: string;
  /** The spec's filter on it, if any (e.g. `member = '1'`). */
  filter?: string;
};

export const sourceKey = (slug: string, dataset: string) => `${slug}|${dataset}`;

/** `project.name` -> [project, name]. */
export const splitDataset = (qualified: string): [string, string] => {
  const dot = qualified.indexOf('.');
  return [qualified.slice(0, dot), qualified.slice(dot + 1)];
};

const asList = <T>(value: T | T[]): T[] => (Array.isArray(value) ? value : [value]);

async function loadSources(): Promise<Source[]> {
  const evaluations = await call(() =>
    api.GET('/v1/projects/{name}/evaluations', { params: { path: { name: PROJECT } } })
  );
  const perEvaluation = await Promise.all(
    evaluations
      .filter((e) => e.slug.startsWith(PREFIX))
      .map(async ({ slug }): Promise<Source[]> => {
        const run = await latestRun(PROJECT, slug);
        if (!run) return [];
        const path = { name: PROJECT, slug };
        const [saved, found] = await Promise.all([
          // The spec the run ran (the current one when the run doesn't say).
          run.version == null
            ? call(() =>
                api.GET('/v1/projects/{name}/evaluations/{slug}', { params: { path } })
              ).then((e) => e.spec)
            : call(() =>
                api.GET('/v1/projects/{name}/evaluations/{slug}/versions/{version}', {
                  params: { path: { ...path, version: run.version! } },
                })
              ),
          runResultsDistinct(PROJECT, run.id, ['secondary_dataset']),
        ]);
        // The spec as the API returns it: its output schema (lists, not pairs).
        const spec = saved as unknown as EvaluationSpec;
        const present = new Set(found.values.map((v) => String(v[0])));
        return asList(spec.inputs.secondary)
          .filter((input) => 'dataset' in input && present.has(input.dataset))
          .map((input) => {
            const dataset = (input as { dataset: string }).dataset;
            return {
              key: sourceKey(slug, dataset),
              slug,
              runId: run.id,
              spec,
              dataset,
              filter: (input as { filter?: string | null }).filter ?? undefined,
            };
          });
      })
  );
  return perEvaluation.flat().sort((a, b) => a.key.localeCompare(b.key));
}

/** Every NWMD evaluation's secondary datasets, from each one's latest succeeded run. */
export const useNwmdSources = () =>
  useQuery({
    queryKey: [...keys.evaluations(PROJECT), 'nwmd-sources'],
    queryFn: loadSources,
  });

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

export type Gage = { locationKey: string; name: string; geometry: Geometry | null };

/**
 * The primary dataset's series, located: series key -> its location in the dataset's
 * layer, the location's name and its geometry. Read whole (a few columns of each) once a
 * session: the map places each selection's results with it.
 */
export const usePrimaryLocations = (primary: string | undefined) =>
  useQuery({
    queryKey: [...keys.all, 'nwmd-locations', primary],
    queryFn: async () => {
      const [project, dataset] = splitDataset(primary!);
      const shown = await call(() =>
        api.GET('/v1/projects/{name}/datasets/{dataset}', {
          params: { path: { name: project, dataset } },
        })
      );
      const ts = shown.timeseries;
      if (!ts?.location_layer) throw new Error(`${primary} has no location layer`);
      const [series, places] = await Promise.all([
        datasetRows(project, ts.series_table, { columns: ['series_key', 'location_key'] }),
        datasetRows(project, ts.location_layer, {
          columns: ['location_key', 'name', 'geometry'],
        }),
      ]);
      const placeOf = new Map(places.map((r) => [String(r.location_key), r]));
      const gages = new Map<string, Gage>();
      for (const r of series) {
        const locationKey = String(r.location_key);
        const place = placeOf.get(locationKey);
        gages.set(String(r.series_key), {
          locationKey,
          name: String((place?.name as string | null) ?? ''),
          geometry: (place?.geometry as Geometry | null) ?? null,
        });
      }
      return { project, layer: ts.location_layer, gages };
    },
    enabled: !!primary,
    staleTime: FOREVER,
  });

/** A crosswalk relation (`project.name`), whole: left key -> right key. */
export const useCrosswalk = (relation: string | undefined) =>
  useQuery({
    queryKey: [...keys.all, 'nwmd-crosswalk', relation],
    queryFn: async () => {
      const [project, dataset] = splitDataset(relation!);
      const rows = await datasetRows(project, dataset, { columns: ['left_key', 'right_key'] });
      return new Map(rows.map((r) => [String(r.left_key), String(r.right_key)]));
    },
    enabled: !!relation,
    staleTime: FOREVER,
  });

/** One location's row in a layer (every attribute). */
export const useLayerRow = (project?: string, layer?: string, locationKey?: string) =>
  useQuery({
    queryKey: keys.datasetRows(project ?? '', layer ?? '', undefined, locationKey),
    queryFn: async (): Promise<Row | null> => {
      const rows = await datasetRows(project!, layer!, {
        filter: f.eq('location_key', locationKey!),
        maxRows: 1,
      });
      return rows[0] ?? null;
    },
    enabled: !!project && !!layer && !!locationKey,
    staleTime: FOREVER,
  });

/** Values are read in this unit, observed and forecast alike. */
export const UNIT = 'm3/s';

const iso = (d: Date) => d.toISOString().replace('.000Z', 'Z');

/**
 * A gage's observations over `[start, end)` and the source's forecasts issued in it, as
 * the timeseries chart takes them (one series per forecast).
 */
export const useForecastTimeseries = (
  source: Source | undefined,
  location: string | undefined,
  secondaryKey: string | undefined,
  window: { start: Date; end: Date } | null
) => {
  const primary = source?.spec.inputs.primary;
  const primaryDataset = primary && 'dataset' in primary ? primary.dataset : undefined;
  const range = window ? [iso(window.start), iso(window.end)] : null;
  return useQuery({
    queryKey: [...keys.all, 'nwmd-timeseries', source?.key, location, secondaryKey, range],
    queryFn: async ({ signal }) => {
      const [start, end] = range!;
      const [pp, pn] = splitDataset(primaryDataset!);
      const [sp, sn] = splitDataset(source!.dataset);
      const [observed, forecast] = await Promise.all([
        datasetRows(pp, pn, {
          columns: ['value_time', 'value'],
          filter: f.and(
            f.eq('series_key', location!),
            f.gte('value_time', start),
            f.lt('value_time', end)
          ),
          unit: UNIT,
          signal,
        }),
        secondaryKey
          ? datasetRows(sp, sn, {
              columns: ['reference_time', 'value_time', 'value'],
              filter: f.and(
                source!.filter,
                f.eq('series_key', secondaryKey),
                f.gte('reference_time', start),
                f.lt('reference_time', end)
              ),
              unit: UNIT,
              signal,
            })
          : Promise.resolve([]),
      ]);
      return {
        primary: toSeries(observed, {
          series_type: 'primary',
          primary_location_id: location!,
          reference_time: null,
          configuration_name: pn,
        }),
        secondary: forecasts(forecast, location!, secondaryKey, sn),
      };
    },
    enabled: !!source && !!primaryDataset && !!location && !!range,
    staleTime: FOREVER,
  });
};

type SeriesHead = Pick<
  Timeseries,
  'series_type' | 'primary_location_id' | 'reference_time' | 'configuration_name'
> & { secondary_location_id?: string };

const point = (r: Row) => ({ value_time: String(r.value_time), value: Number(r.value) });
const byTime = (a: { value_time: string }, b: { value_time: string }) =>
  a.value_time.localeCompare(b.value_time);

function toSeries(rows: Row[], head: SeriesHead): Timeseries[] {
  if (!rows.length) return [];
  return [
    {
      ...head,
      variable_name: 'streamflow',
      unit_name: UNIT,
      timeseries: rows.map(point).sort(byTime),
    },
  ];
}

function forecasts(rows: Row[], location: string, secondaryKey: string | undefined, name: string) {
  const byReference = new Map<string, Row[]>();
  for (const r of rows) {
    const ref = String(r.reference_time);
    if (!byReference.has(ref)) byReference.set(ref, []);
    byReference.get(ref)!.push(r);
  }
  return [...byReference.keys()].sort().flatMap((ref) =>
    toSeries(byReference.get(ref)!, {
      series_type: 'secondary',
      primary_location_id: location,
      secondary_location_id: secondaryKey,
      reference_time: ref,
      configuration_name: name,
    })
  );
}
