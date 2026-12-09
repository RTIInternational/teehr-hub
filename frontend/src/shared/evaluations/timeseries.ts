/**
 * A gage's observations and a source's forecasts for it, read from their datasets in
 * one unit (the person's: US or metric streamflow), as the timeseries chart takes them
 * (one series per forecast).
 */

import { useQueries, useQuery } from '@tanstack/react-query';

import { usePreferredUnit } from '@/shared/preferences';
import type { Timeseries } from '@/shared/types/timeseries';
import { datasetRows, f, keys, type Row } from '@/shared/v1';

import { FOREVER } from './locations';
import { splitDataset, type Source } from './sources';

/** Streamflow's dimension: values are read in the person's unit for it. */
const FLOW = 'volume_flow';

/** `[start, end)`. */
export type Window = { start: Date; end: Date };

const iso = (d: Date) => d.toISOString().replace('.000Z', 'Z');

type SeriesHead = Pick<
  Timeseries,
  'series_type' | 'primary_location_id' | 'reference_time' | 'configuration_name'
> & { secondary_location_id?: string };

const point = (r: Row) => ({ value_time: String(r.value_time), value: Number(r.value) });
const byTime = (a: { value_time: string }, b: { value_time: string }) =>
  a.value_time.localeCompare(b.value_time);

function toSeries(rows: Row[], head: SeriesHead, unit: string): Timeseries[] {
  if (!rows.length) return [];
  return [
    {
      ...head,
      variable_name: 'streamflow',
      unit_name: unit,
      timeseries: rows.map(point).sort(byTime),
    },
  ];
}

/** A gage's observations over the window. */
export const useObservations = (
  primary: string | undefined,
  location: string | undefined,
  window: Window | null
) => {
  const range = window ? [iso(window.start), iso(window.end)] : null;
  const unit = usePreferredUnit(FLOW);
  return useQuery({
    queryKey: [...keys.all, 'observations', primary, location, range, unit],
    queryFn: async ({ signal }): Promise<Timeseries[]> => {
      const [start, end] = range!;
      const [project, name] = splitDataset(primary!);
      const rows = await datasetRows(project, name, {
        columns: ['value_time', 'value'],
        filter: f.and(
          f.eq('series_key', location!),
          f.gte('value_time', start),
          f.lt('value_time', end)
        ),
        unit,
        signal,
      });
      return toSeries(
        rows,
        {
          series_type: 'primary',
          primary_location_id: location!,
          reference_time: null,
          configuration_name: name,
        },
        unit!
      );
    },
    enabled: !!primary && !!location && !!range && !!unit,
    staleTime: FOREVER,
  });
};

/** A forecast read: a source's series for one gage, issued in a window. */
export type ForecastRead = {
  source: Source;
  location: string;
  /** The source's series for the gage (its crosswalk's right key). */
  secondaryKey: string;
  window: Window;
};

const forecastQuery = (read: ForecastRead | null, unit: string | undefined) => {
  const range = read ? [iso(read.window.start), iso(read.window.end)] : null;
  return {
    queryKey: [
      ...keys.all,
      'forecasts',
      read?.source.key,
      read?.secondaryKey,
      read?.source.filter,
      range,
      unit,
    ],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Timeseries[]> => {
      const { source, location, secondaryKey } = read!;
      const [start, end] = range!;
      const [project, name] = splitDataset(source.dataset);
      const rows = await datasetRows(project, name, {
        columns: ['reference_time', 'value_time', 'value'],
        filter: f.and(
          source.filter,
          f.eq('series_key', secondaryKey),
          f.gte('reference_time', start),
          f.lt('reference_time', end)
        ),
        unit,
        signal,
      });
      const byReference = new Map<string, Row[]>();
      for (const r of rows) {
        const ref = String(r.reference_time);
        if (!byReference.has(ref)) byReference.set(ref, []);
        byReference.get(ref)!.push(r);
      }
      return [...byReference.keys()].sort().flatMap((ref) =>
        toSeries(
          byReference.get(ref)!,
          {
            series_type: 'secondary',
            primary_location_id: location,
            secondary_location_id: secondaryKey,
            reference_time: ref,
            configuration_name: name,
          },
          unit!
        )
      );
    },
    enabled: !!read && !!unit,
    staleTime: FOREVER,
  };
};

/** A source's forecasts for a gage issued in the window (one series per forecast). */
export const useForecasts = (read: ForecastRead | null) =>
  useQuery(forecastQuery(read, usePreferredUnit(FLOW)));

/** Several sources' forecasts at once, all series together. */
export const useManyForecasts = (reads: ForecastRead[]) => {
  const unit = usePreferredUnit(FLOW);
  const results = useQueries({ queries: reads.map((read) => forecastQuery(read, unit)) });
  return {
    data: results.flatMap((r) => r.data ?? []),
    isLoading: results.some((r) => r.isLoading),
    error: results.find((r) => r.error)?.error ?? null,
  };
};

/** A simulation read: a source's series for one gage over a window of value times. */
export type SimulationRead = {
  source: Source;
  location: string;
  secondaryKey: string;
  window: Window;
};

const simulationQuery = (read: SimulationRead, unit: string | undefined) => {
  const range = [iso(read.window.start), iso(read.window.end)];
  return {
    queryKey: [
      ...keys.all,
      'simulations',
      read.source.key,
      read.secondaryKey,
      read.source.filter,
      range,
      unit,
    ],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Timeseries[]> => {
      const [start, end] = range;
      const [project, name] = splitDataset(read.source.dataset);
      const rows = await datasetRows(project, name, {
        columns: ['value_time', 'value'],
        filter: f.and(
          read.source.filter,
          f.eq('series_key', read.secondaryKey),
          f.gte('value_time', start),
          f.lt('value_time', end)
        ),
        unit,
        signal,
      });
      return toSeries(
        rows,
        {
          series_type: 'secondary',
          primary_location_id: read.location,
          secondary_location_id: read.secondaryKey,
          reference_time: null,
          configuration_name: name,
        },
        unit!
      );
    },
    enabled: !!unit,
    staleTime: FOREVER,
  };
};

/** Several sources' simulations of a gage over a window, all series together. */
export const useManySimulations = (reads: SimulationRead[]) => {
  const unit = usePreferredUnit(FLOW);
  const results = useQueries({ queries: reads.map((read) => simulationQuery(read, unit)) });
  return {
    data: results.flatMap((r) => r.data ?? []),
    isLoading: results.some((r) => r.isLoading),
    error: results.find((r) => r.error)?.error ?? null,
  };
};
