import { skipToken, useQueries, useQuery } from '@tanstack/react-query';

import type { GriddedTimeseriesFilters } from '@/shared/types/gridded/timeseries';
import { parseUtcTime, shortestStep } from '@/shared/utils/dates';
import { datasetRows, f } from '@/shared/v1';

import { MAX_NUM_TIMESTEPS } from './edr';
import { PUBLIC, publicDatasetsQueryOptions } from './layers';
import { timestepsQueryOptions } from './timesteps';

type PolygonTimeseriesArgs = GriddedTimeseriesFilters & {
  locationKey?: string;
  // The repo variable averaged
  variable: string | null;
  // End of the default span: the map's date when the timeseries was loaded
  anchor?: string;
};

export type PolygonSeries = {
  name: string;
  variable: string;
  unit: string;
  times: string[];
  values: (number | null)[];
};

// Times are naive UTC, so shift in UTC and drop the zone again
const msBefore = (time: string, ms: number) =>
  new Date(parseUtcTime(time) - ms).toISOString().slice(0, 19);

// The API's times carry their zone: plotted as naive UTC, as the point series are
const naive = (time: string) => new Date(parseUtcTime(time)).toISOString().slice(0, 19);

// A filter's times carry their zone (the date inputs give naive UTC to the minute)
const utc = (time: string) => new Date(parseUtcTime(time)).toISOString();

// A mean areal dataset names its repo bare, or qualified when the repo is another project's
const repoName = (ref: string) =>
  ref.startsWith(`${PUBLIC}.`) ? ref.slice(PUBLIC.length + 1) : ref;

// Mean areal timeseries of a polygon from the control plane, one series per dataset that
// averages the map's variable from one of the chosen repos. Mean areal series are keyed
// by the polygon's location key. Forecasts aren't shown yet, so they're left out.
export const usePolygonTimeseries = ({
  locationKey,
  datasets: repos,
  variable,
  start_date,
  end_date,
  anchor,
}: PolygonTimeseriesArgs) => {
  const catalog = useQuery(publicDatasetsQueryOptions);
  const sources = (catalog.data ?? []).filter(
    (d) =>
      d.mean_areal &&
      repos.includes(repoName(d.mean_areal.repo)) &&
      d.mean_areal.variable === variable &&
      d.timeseries?.role !== 'forecast'
  );
  const useDefaultSpan = !start_date && !end_date;
  // Default span: MAX_NUM_TIMESTEPS of the repos' shortest step, as for point queries
  const timesteps = useQueries({
    queries: sources.map((d) => ({
      ...timestepsQueryOptions(repoName(d.mean_areal!.repo)),
      enabled: useDefaultSpan,
    })),
  });
  const step = Math.min(...timesteps.map((t) => shortestStep((t.data ?? []).map(parseUtcTime))));
  const spanMs = Number.isFinite(step) ? MAX_NUM_TIMESTEPS * step : null;
  const start = useDefaultSpan ? anchor && spanMs !== null && msBefore(anchor, spanMs) : start_date;
  const end = useDefaultSpan ? anchor : end_date;
  const names = sources.map((d) => d.name);

  return useQuery({
    queryKey: ['gridded', 'polygonTimeseries', locationKey, names, start, end],
    queryFn:
      catalog.data && locationKey && variable && (!useDefaultSpan || start)
        ? ({ signal }) =>
            Promise.all(
              sources.map(async (d): Promise<PolygonSeries> => {
                const rows = await datasetRows(PUBLIC, d.name, {
                  columns: ['value_time', 'value'],
                  filter: f.and(
                    f.eq('series_key', locationKey),
                    start && f.gte('value_time', utc(start)),
                    end && f.lte('value_time', utc(end))
                  ),
                  signal,
                });
                const points = rows
                  .map((r) => ({
                    time: naive(String(r.value_time)),
                    value: r.value as number | null,
                  }))
                  .sort((a, b) => a.time.localeCompare(b.time));
                return {
                  name: d.name,
                  variable: d.timeseries!.variable,
                  unit: d.timeseries!.unit,
                  times: points.map((p) => p.time),
                  values: points.map((p) => p.value),
                };
              })
            ).then((series) => series.filter((s) => s.times.length > 0))
        : skipToken,
  });
};
