import { useMemo } from 'react';

import {
  primaryDataset,
  resultFeatures,
  useCrosswalk,
  usePrimaryLocations,
} from '@/shared/evaluations';

import { useDashboard } from '../DashboardContext';
import { useMapResults } from '../queries/nwmd';
import { applyAltHypothesisFilter } from '../utils/utils';
import { useSelection } from './useSelection';

/**
 * The map's gages: the selected results, one feature per gage with its metrics, placed
 * and named from the primary dataset's layer (read once; `location_id`, `name`, and
 * `secondary_location_id` from the crosswalk), less those the alternative hypothesis
 * rejects. A gage the layer doesn't place isn't shown.
 */
export const useFilteredLocations = () => {
  const { state } = useDashboard();
  const { source, options, ready, isLoading } = useSelection();
  const { metricName, altHypothesis95 } = state.mapFilters;

  const results = useMapResults(source, options, state.mapFilters, ready);
  const gages = usePrimaryLocations(primaryDataset(source?.spec));
  const crosswalk = useCrosswalk(source?.spec.pair?.relation ?? undefined);

  const data = useMemo(() => {
    if (!results.data || !gages.data) return undefined;
    const named = resultFeatures(results.data, gages.data.gages, crosswalk.data);
    const interval = metricName ? options?.intervals[metricName] : undefined;
    if (!metricName || !altHypothesis95 || !interval) return named;
    return applyAltHypothesisFilter(named, interval, altHypothesis95);
  }, [results.data, gages.data, crosswalk.data, metricName, altHypothesis95, options]);

  return {
    ...results,
    data,
    error: results.error ?? gages.error ?? crosswalk.error,
    isLoading: isLoading || results.isLoading || gages.isLoading,
  };
};
