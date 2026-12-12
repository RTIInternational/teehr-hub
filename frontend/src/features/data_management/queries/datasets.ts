/**
 * The public timeseries datasets and what each holds (v1 API), from table metadata
 * alone: `GET .../datasets` for the records, and `.../datasets/{name}/coverage` for
 * rows, time ranges and rows per partition, read without scanning any data. Loaded
 * once, all together: a few dozen small requests.
 */

import { useQuery } from '@tanstack/react-query';

import { formatUnitName } from '@/shared/utils/formatters';
import { api, call, keys, type components } from '@/shared/v1';

export const PROJECT = 'public';

type Coverage = components['schemas']['CoverageOut'];

export type DatasetRow = {
  name: string;
  role: string;
  variable: string;
  unit: string;
  statistic: string;
  period: string;
  description: string | null;
  seriesTable: string;
  /** Rows in the series table: every series of the datasets that share it. */
  series: number | null;
  /** The other datasets sharing its series table (their series are counted together). */
  sharedWith: string[];
  rows: number;
  bytes: number;
  firstValueTime: string | null;
  lastValueTime: string | null;
  firstReferenceTime: string | null;
  lastReferenceTime: string | null;
  updatedAt: string | null;
  /** Rows per partition (`2025-03` or `2025`), in order. */
  partitions: { partition: string; rows: number }[];
};

const coverage = (name: string) =>
  call(() =>
    api.GET('/v1/projects/{name}/datasets/{dataset}/coverage', {
      params: { path: { name: PROJECT, dataset: name } },
    })
  );

async function loadCatalog(): Promise<DatasetRow[]> {
  const datasets = await call(() =>
    api.GET('/v1/projects/{name}/datasets', { params: { path: { name: PROJECT } } })
  );
  const timeseries = datasets.filter((d) => d.timeseries);
  const seriesTables = [...new Set(timeseries.map((d) => d.timeseries!.series_table))];
  const [covered, seriesCoverage] = await Promise.all([
    Promise.all(timeseries.map((d) => coverage(d.name))),
    Promise.all(seriesTables.map((t) => coverage(t).catch((): Coverage | null => null))),
  ]);
  const seriesRows = new Map(seriesTables.map((t, i) => [t, seriesCoverage[i]?.rows ?? null]));
  const sharing = new Map<string, string[]>();
  for (const d of timeseries) {
    const t = d.timeseries!.series_table;
    sharing.set(t, [...(sharing.get(t) ?? []), d.name]);
  }
  return timeseries.map((d, i) => {
    const ts = d.timeseries!;
    const c = covered[i];
    const range = (column: string) => c.time_ranges[column] ?? { first: null, last: null };
    return {
      name: d.name,
      role: ts.role,
      variable: ts.variable,
      unit: formatUnitName(ts.unit ?? null),
      statistic: ts.statistic,
      period: ts.period,
      description: d.description,
      seriesTable: ts.series_table,
      series: seriesRows.get(ts.series_table) ?? null,
      sharedWith: (sharing.get(ts.series_table) ?? []).filter((n) => n !== d.name),
      rows: c.rows,
      bytes: c.bytes,
      firstValueTime: range('value_time').first,
      lastValueTime: range('value_time').last,
      firstReferenceTime: range('reference_time').first,
      lastReferenceTime: range('reference_time').last,
      updatedAt: c.updated_at,
      partitions: c.partitions,
    };
  });
}

/** Every public timeseries dataset, with what it holds. */
export const useDatasetCatalog = () =>
  useQuery({
    queryKey: [...keys.datasets(PROJECT), 'catalog'],
    queryFn: loadCatalog,
    staleTime: 5 * 60 * 1000,
  });
