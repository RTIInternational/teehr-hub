/**
 * Where a dashboard's gages are and how they pair: a primary dataset's series located
 * in its layer (read once a session), crosswalks, and one location's layer row.
 */

import { useQueries, useQuery } from '@tanstack/react-query';
import type { Geometry } from 'geojson';

import { layerTiles } from '@/shared/pmtiles';
import { api, call, datasetRows, f, keys, type Row } from '@/shared/v1';

import { splitDataset } from './sources';

/** Data that doesn't change in a session (layers, crosswalks, run results). */
export const FOREVER = Infinity;

export type Gage = { locationKey: string; name: string; geometry: Geometry | null };

const BBOX = ['bbox_xmin', 'bbox_ymin', 'bbox_xmax', 'bbox_ymax'] as const;

/** A row's bounds as a polygon (a point when they're one), or null without them. */
export function bboxGeometry(row: Row): Geometry | null {
  const [w, s, e, n] = BBOX.map((c) => row[c]);
  if (![w, s, e, n].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const [x0, y0, x1, y1] = [w, s, e, n] as number[];
  if (x0 === x1 && y0 === y1) return { type: 'Point', coordinates: [x0, y0] };
  const ring = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ];
  return { type: 'Polygon', coordinates: [ring] };
}

/**
 * The primary dataset's series, located: series key -> its location in the dataset's
 * layer, the location's name and its geometry. Read whole (a few columns of each) once a
 * session: maps place each selection's results with it.
 *
 * A layer of lines or polygons with vector tiles (ADR-0026) isn't read with its
 * geometry, which can run to hundreds of MB: each location's ``geometry`` is then its
 * bounding box (to fit a map to), and maps draw the shapes from ``tiles``. Point layers
 * are read whole (a couple of MB for 30k gages, no smaller as tiles).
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
    const layer = await call(() =>
      api.GET('/v1/projects/{name}/datasets/{dataset}', {
        params: { path: { name: project, dataset: ts.location_layer! } },
      })
    );
    const kind = layer.layer?.tiles?.kind;
    const tiled = kind === 'line' || kind === 'polygon';
    const [series, places] = await Promise.all([
      datasetRows(project, ts.series_table, { columns: ['series_key', 'location_key'] }),
      datasetRows(project, ts.location_layer, {
        columns: ['location_key', 'name', ...(tiled ? BBOX : ['geometry'])],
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
        geometry: place
          ? tiled
            ? bboxGeometry(place)
            : ((place.geometry as Geometry | null) ?? null)
          : null,
      });
    }
    return {
      project,
      layer: ts.location_layer,
      gages,
      tiles: tiled ? layerTiles(project, ts.location_layer) : null,
    };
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
