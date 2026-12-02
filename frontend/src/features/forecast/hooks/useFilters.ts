import { useCallback } from 'react';

import {
  ActionTypes,
  useDashboard,
  type ForecastMapFilters,
  type ForecastTimeseriesFilters,
} from '../DashboardContext';

export const useFilters = () => {
  const { state, dispatch } = useDashboard();

  const updateMapFilters = useCallback(
    (filters: Partial<ForecastMapFilters>) => {
      dispatch({ type: ActionTypes.UPDATE_MAP_FILTERS, payload: filters });
    },
    [dispatch]
  );

  const updateTimeseriesFilters = useCallback(
    (filters: Partial<ForecastTimeseriesFilters>) => {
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
