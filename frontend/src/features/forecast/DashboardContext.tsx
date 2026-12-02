import React, { createContext, useContext, useReducer, type Dispatch } from 'react';

import { FORECAST_DASHBOARD_DEFAULTS } from '@/config/dashboardDefaults';
import type { MapLocation } from '@/shared/types/locations';
import type { MapMetric } from '@/shared/types/maps';

/** The map's selections: a source (`sourceKey`) and the metric it's colored by. */
export type ForecastMapFilters = {
  configuration?: string | null;
  metricName?: MapMetric | null;
};

/** The timeseries' windows (datetime-local strings, UTC) and the sources it plots. */
export type ForecastTimeseriesFilters = {
  start: string;
  end: string;
  /** Source keys; empty: the map's source. */
  sources: string[];
  referenceStart: string;
  referenceEnd: string;
};

export type DashboardState = {
  mapFilters: ForecastMapFilters;
  timeseriesFilters: ForecastTimeseriesFilters;
  selectedLocation: MapLocation | null;
  mapLoaded: boolean;
  error: string | null;
};

export const ActionTypes = {
  UPDATE_MAP_FILTERS: 'UPDATE_MAP_FILTERS',
  UPDATE_TIMESERIES_FILTERS: 'UPDATE_TIMESERIES_FILTERS',
  SELECT_LOCATION: 'SELECT_LOCATION',
  SET_MAP_LOADED: 'SET_MAP_LOADED',
  SET_ERROR: 'SET_ERROR',
  CLEAR_ERROR: 'CLEAR_ERROR',
} as const;

type DashboardAction =
  | { type: typeof ActionTypes.UPDATE_MAP_FILTERS; payload: Partial<ForecastMapFilters> }
  | {
      type: typeof ActionTypes.UPDATE_TIMESERIES_FILTERS;
      payload: Partial<ForecastTimeseriesFilters>;
    }
  | { type: typeof ActionTypes.SELECT_LOCATION; payload: MapLocation | null }
  | { type: typeof ActionTypes.SET_MAP_LOADED; payload: boolean }
  | { type: typeof ActionTypes.SET_ERROR; payload: string }
  | { type: typeof ActionTypes.CLEAR_ERROR };

/** A datetime-local value (minutes, UTC) `days` before now. */
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);

const initialState = (): DashboardState => ({
  mapFilters: {},
  timeseriesFilters: {
    start: daysAgo(FORECAST_DASHBOARD_DEFAULTS.timeseriesDays),
    end: daysAgo(0),
    sources: [],
    referenceStart: daysAgo(FORECAST_DASHBOARD_DEFAULTS.timeseriesDays),
    referenceEnd: daysAgo(0),
  },
  selectedLocation: null,
  mapLoaded: false,
  error: null,
});

const reducer = (state: DashboardState, action: DashboardAction): DashboardState => {
  switch (action.type) {
    case ActionTypes.UPDATE_MAP_FILTERS:
      return { ...state, mapFilters: { ...state.mapFilters, ...action.payload } };
    case ActionTypes.UPDATE_TIMESERIES_FILTERS:
      return { ...state, timeseriesFilters: { ...state.timeseriesFilters, ...action.payload } };
    case ActionTypes.SELECT_LOCATION:
      return { ...state, selectedLocation: action.payload };
    case ActionTypes.SET_MAP_LOADED:
      return { ...state, mapLoaded: action.payload };
    case ActionTypes.SET_ERROR:
      return { ...state, error: action.payload };
    case ActionTypes.CLEAR_ERROR:
      return { ...state, error: null };
    default:
      return state;
  }
};

const DashboardContext = createContext<
  { state: DashboardState; dispatch: Dispatch<DashboardAction> } | undefined
>(undefined);

export const DashboardProvider = ({ children }: { children: React.ReactNode }) => {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  return (
    <DashboardContext.Provider value={{ state, dispatch }}>{children}</DashboardContext.Provider>
  );
};

export const useDashboard = () => {
  const context = useContext(DashboardContext);
  if (!context) {
    throw new Error('useForecastDashboard must be used within a ForecastDashboardProvider');
  }
  return context;
};
