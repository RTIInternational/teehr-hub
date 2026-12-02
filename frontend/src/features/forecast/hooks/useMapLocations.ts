import { useMemo } from 'react';

import type { MapLocations } from '@/shared/components/ResultsMap';
import {
  primaryDataset,
  resultFeatures,
  useCrosswalk,
  usePrimaryLocations,
} from '@/shared/evaluations';

import { useMapResults } from '../queries/forecast';
import { useSelection } from './useSelection';

/** The map's gages: the source's results over every lead time, placed and named. */
export const useMapLocations = (): MapLocations => {
  const { source, isLoading } = useSelection();
  const results = useMapResults(source);
  const gages = usePrimaryLocations(primaryDataset(source?.spec));
  const crosswalk = useCrosswalk(source?.spec.pair?.relation ?? undefined);
  const data = useMemo(
    () =>
      results.data && gages.data
        ? resultFeatures(results.data, gages.data.gages, crosswalk.data)
        : undefined,
    [results.data, gages.data, crosswalk.data]
  );
  return {
    data,
    isLoading: isLoading || results.isLoading || gages.isLoading,
    error: results.error ?? gages.error ?? crosswalk.error,
  };
};
