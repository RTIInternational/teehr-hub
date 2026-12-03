/**
 * The USGS gages (the public `usgs_gages` layer) and, for one gage, what each public
 * timeseries holds there, from the series inventories (v1 API).
 *
 * A gage's datasets: each series table's series at the gage, those the crosswalks link to
 * them, then each dataset's inventory rows for those series. A few dozen small filtered
 * reads (series tables and inventories are sorted by series key).
 */

import { skipToken, useQuery } from '@tanstack/react-query';

import { api, call, datasetRows, f, keys, type Row } from '@/shared/v1';

import {
  seriesAtGage,
  summarize,
  type CrosswalkLink,
  type GageDataset,
  type InventoryRow,
} from '../utils/gageInventory';
import { PROJECT } from './datasets';

export const GAGES = 'usgs_gages';

/** Layer columns not offered in the table (geometry and its bounds). */
const HIDDEN = new Set(['geometry', 'bbox_xmin', 'bbox_ymin', 'bbox_xmax', 'bbox_ymax']);

const datasets = () =>
  call(() => api.GET('/v1/projects/{name}/datasets', { params: { path: { name: PROJECT } } }));

/** The gage layer's attribute columns, for the table's column picker. */
export const useGageColumns = () =>
  useQuery({
    queryKey: [...keys.datasets(PROJECT), GAGES, 'columns'],
    queryFn: () =>
      call(() =>
        api.GET('/v1/projects/{name}/datasets/{dataset}', {
          params: { path: { name: PROJECT, dataset: GAGES } },
        })
      ),
    select: (d) =>
      d.columns
        .filter((c) => !HIDDEN.has(c.name))
        .map((c) => ({ key: c.name, label: c.doc || c.name })),
    staleTime: Infinity,
  });

/** Every gage with `columns` (and its point, from the bounds). */
export const useGages = (columns: string[]) =>
  useQuery({
    queryKey: [...keys.datasets(PROJECT), GAGES, 'rows', columns],
    queryFn: () =>
      datasetRows(PROJECT, GAGES, {
        columns: [...new Set([...columns, 'bbox_xmin', 'bbox_ymin'])],
      }),
    placeholderData: (previous) => previous,
    staleTime: 5 * 60 * 1000,
  });

async function loadGage(gage: string): Promise<GageDataset[]> {
  const all = await datasets();
  const timeseries = all.filter((d) => d.timeseries?.inventory);
  const tables = [...new Set(timeseries.map((d) => d.timeseries!.series_table))];
  const direct = new Map(
    await Promise.all(
      tables.map(async (t) => {
        const rows = await datasetRows(PROJECT, t, {
          columns: ['series_key'],
          filter: f.eq('location_key', gage),
        });
        return [t, rows.map((r) => String(r.series_key))] as [string, string[]];
      })
    )
  );
  const crosswalks: CrosswalkLink[] = await Promise.all(
    all
      .filter((d) => d.crosswalk)
      .map(async (d) => {
        const { left_series_table: leftTable, right_series_table: rightTable } = d.crosswalk!;
        const left = direct.get(leftTable) ?? [];
        const right = direct.get(rightTable) ?? [];
        const filter = f.or(
          left.length > 0 && f.isIn('left_key', left),
          right.length > 0 && f.isIn('right_key', right)
        );
        const rows = filter
          ? await datasetRows(PROJECT, d.name, { columns: ['left_key', 'right_key'], filter })
          : [];
        return { leftTable, rightTable, rows: rows as CrosswalkLink['rows'] };
      })
  );
  const series = seriesAtGage(direct, crosswalks);
  const found = await Promise.all(
    timeseries.map(async (d) => {
      const ts = d.timeseries!;
      const keys = [...(series.get(ts.series_table) ?? [])];
      if (!keys.length) return null;
      const rows: Row[] = await datasetRows(PROJECT, ts.inventory!, {
        filter: f.isIn('series_key', keys),
      });
      return summarize({ name: d.name, role: ts.role }, rows as InventoryRow[]);
    })
  );
  return found.filter((d): d is GageDataset => d !== null);
}

/** What each public timeseries holds at `gage` (none selected: idle). */
export const useGageDatasets = (gage: string | null) =>
  useQuery({
    queryKey: [...keys.datasets(PROJECT), GAGES, 'gage', gage],
    queryFn: gage ? () => loadGage(gage) : skipToken,
    staleTime: 5 * 60 * 1000,
  });
