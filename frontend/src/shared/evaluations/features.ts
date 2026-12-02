/** Results rows placed on a map: a point feature per gage the layer places. */

import type { Feature, FeatureCollection, Point } from 'geojson';

import type { Row } from '@/shared/v1';

import type { Gage } from './locations';

/**
 * A feature per row with a placed gage (`primary_series_key`), its properties the row
 * and `location_id`, `name` and `secondary_location_id` (from `crosswalk`). Rows whose
 * gage the layer doesn't place are left out.
 */
export function resultFeatures(
  rows: Row[],
  gages: Map<string, Gage>,
  crosswalk?: Map<string, string>
): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: rows.flatMap((row): Feature<Point>[] => {
      const key = String(row.primary_series_key);
      const gage = gages.get(key);
      if (!gage?.geometry) return [];
      return [
        {
          type: 'Feature',
          geometry: gage.geometry as Point,
          properties: {
            ...row,
            location_id: key,
            name: gage.name || key,
            secondary_location_id: crosswalk?.get(key),
          },
        },
      ];
    }),
  };
}
