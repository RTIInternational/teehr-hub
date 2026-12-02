import { useCallback } from 'react';

import {
  ActionTypes,
  useDashboard,
  type RetrospectiveMapFilters,
  type RetrospectiveTimeseriesFilters,
} from '../DashboardContext';

export const useFilters = () => {
  const { state, dispatch } = useDashboard();

  const updateMapFilters = useCallback(
    (filters: Partial<RetrospectiveMapFilters>) => {
      dispatch({ type: ActionTypes.UPDATE_MAP_FILTERS, payload: filters });
    },
    [dispatch]
  );

  const updateTimeseriesFilters = useCallback(
    (filters: Partial<RetrospectiveTimeseriesFilters>) => {
      dispatch({ type: ActionTypes.UPDATE_TIMESERIES_FILTERS, payload: filters });
    },
    [dispatch]
  );

  return {
    mapFilters: state.mapFilters,
    timeseriesFilters: state.timeseriesFilters,
    updateMapFilters,
    updateTimeseriesFilters,
  };
};
