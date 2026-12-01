import { useCallback } from 'react';

import { useDashboard, ActionTypes } from '../DashboardContext';
import type { NwmdMapFilters } from '../types/maps';

export const useFilters = () => {
  const { state, dispatch } = useDashboard();

  const updateMapFilters = useCallback(
    (filters: Partial<NwmdMapFilters>) => {
      dispatch({ type: ActionTypes.UPDATE_MAP_FILTERS, payload: filters });
    },
    [dispatch]
  );

  return {
    mapFilters: state.mapFilters,
    updateMapFilters,
  };
};
