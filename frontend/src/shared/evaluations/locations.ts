/**
 * Where a dashboard's gages are and how they pair: a primary dataset's series located
 * in its layer (read once a session), crosswalks, and one location's layer row.
 */

import { useQueries, useQuery } from '@tanstack/react-query';
import type { Geometry } from 'geojson';

import { api, call, datasetRows, f, keys, type Row } from '@/shared/v1';

import { splitDataset } from './sources';

/** Data that doesn't change in a session (layers, crosswalks, run results). */
export const FOREVER = Infinity;

export type Gage = { locationKey: string; name: string; geometry: Geometry | null };

/**
 * The primary dataset's series, located: series key -> its location in the dataset's
 * layer, the location's name and its geometry. Read whole (a few columns of each) once a
 * session: maps place each selection's results with it.
 */
export const primaryLocationsQuery = (primary: string | undefined) => ({
  queryKey: [...keys.all, 'primary-locations', primary],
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

export const usePrimaryLocations = (primary: string | undefined) =>
  useQuery(primaryLocationsQuery(primary));

const crosswalkQuery = (relation: string | undefined) => ({
  queryKey: [...keys.all, 'crosswalk', relation],
  queryFn: async () => {
    const [project, dataset] = splitDataset(relation!);
    const rows = await datasetRows(project, dataset, { columns: ['left_key', 'right_key'] });
    return new Map(rows.map((r) => [String(r.left_key), String(r.right_key)]));
  },
  enabled: !!relation,
  staleTime: FOREVER,
});

/** A crosswalk relation (`project.name`), whole: left key -> right key. */
export const useCrosswalk = (relation: string | undefined) => useQuery(crosswalkQuery(relation));

/** Several crosswalks, each read once: relation -> left key -> right key. */
export const useCrosswalks = (relations: string[]) => {
  const distinct = [...new Set(relations)];
  const results = useQueries({ queries: distinct.map(crosswalkQuery) });
  const maps = new Map<string, Map<string, string>>();
  distinct.forEach((r, i) => {
    const data = results[i].data;
    if (data) maps.set(r, data);
  });
  return {
    data: maps,
    isLoading: results.some((r) => r.isLoading),
    error: results.find((r) => r.error)?.error ?? null,
  };
};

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
