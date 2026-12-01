import type { FeatureCollection, Point } from 'geojson';
import { useMemo } from 'react';

import { useDashboard } from '../DashboardContext';
import { useCrosswalk, usePrimaryLocations, useResultsGeoJSON } from '../queries/nwmd';
import { applyAltHypothesisFilter } from '../utils/utils';
import { useSelection } from './useSelection';

/**
 * The map's gages: the selected results, one feature per gage with its metrics, named
 * from the primary dataset's layer (`location_id`, `name`, and `secondary_location_id`
 * from the crosswalk), less those the alternative hypothesis rejects.
 */
export const useFilteredLocations = () => {
  const { state } = useDashboard();
  const { source, options, ready, isLoading } = useSelection();
  const { metricName, altHypothesis95 } = state.mapFilters;

  const results = useResultsGeoJSON(source, options, state.mapFilters, ready);
  const primary = source?.spec.inputs.primary;
  const gages = usePrimaryLocations(primary && 'dataset' in primary ? primary.dataset : undefined);
  const crosswalk = useCrosswalk(source?.spec.pair?.relation ?? undefined);

  const data = useMemo(() => {
    if (!results.data) return undefined;
    const named: FeatureCollection<Point> = {
      type: 'FeatureCollection',
      features: results.data.features.map((feature) => {
        const key = String(feature.properties?.primary_series_key);
        return {
          ...(feature as FeatureCollection<Point>['features'][number]),
          properties: {
            ...feature.properties,
            location_id: key,
            name: gages.data?.gages.get(key)?.name || key,
            secondary_location_id: crosswalk.data?.get(key),
          },
        };
      }),
    };
    const interval = metricName ? options?.intervals[metricName] : undefined;
    if (!metricName || !altHypothesis95 || !interval) return named;
    return applyAltHypothesisFilter(named, interval, altHypothesis95);
  }, [results.data, gages.data, crosswalk.data, metricName, altHypothesis95, options]);

  return { ...results, data, isLoading: isLoading || results.isLoading };
};
