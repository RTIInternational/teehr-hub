import React, { createContext, useContext, useReducer, type Dispatch } from 'react';

import type { MapLocation } from '@/shared/types/locations';
import type { MapMetric } from '@/shared/types/maps';

import type { CdfPlots } from './types/cdf';
import type { NwmdMapFilters, ViewportBounds } from './types/maps';

export type DashboardState = {
  mapViewportBounds?: ViewportBounds;
  mapFilters: NwmdMapFilters;
  selectedLocation: MapLocation | null;
  cdfPlotOrder: string[];
  cdfPlots: CdfPlots;
  mapLoaded: boolean;
  error: string | null;
};

type DashboardAction =
  | {
      type: typeof ActionTypes.UPDATE_MAP_FILTERS;
      payload: Partial<NwmdMapFilters>;
    }
  | {
      type: typeof ActionTypes.SELECT_LOCATION;
      payload: MapLocation | null;
    }
  | {
      type: typeof ActionTypes.SET_CDF_PLOT_METRIC;
      payload: { plotId: string; metricName: MapMetric };
    }
  | {
      type: typeof ActionTypes.SET_MAP_LOADED;
      payload: boolean;
    }
  | {
      type: typeof ActionTypes.SET_MAP_VIEWPORT_BOUNDS;
      payload: ViewportBounds;
    }
  | {
      type: typeof ActionTypes.SET_ERROR;
      payload: string;
    }
  | {
      type: typeof ActionTypes.CLEAR_ERROR;
    };

const initialState: DashboardState = {
  mapViewportBounds: undefined,
  // Resolved against the results once they load (useResolvedFilters).
  mapFilters: {},
  selectedLocation: null,
  cdfPlotOrder: ['Metric 1', 'Metric 2', 'Metric 3', 'Metric 4'],
  cdfPlots: {
    'Metric 1': { metricName: 'kling_gupta_efficiency' },
    'Metric 2': { metricName: 'nash_sutcliffe_efficiency' },
    'Metric 3': { metricName: 'multiplicative_bias' },
    'Metric 4': { metricName: 'relative_standard_deviation' },
  },
  mapLoaded: false,
  error: null,
};

export const ActionTypes = {
  UPDATE_MAP_FILTERS: 'UPDATE_MAP_FILTERS',
  SELECT_LOCATION: 'SELECT_LOCATION',
  SET_CDF_PLOT_METRIC: 'SET_CDF_PLOT_METRIC',
  SET_MAP_LOADED: 'SET_MAP_LOADED',
  SET_MAP_VIEWPORT_BOUNDS: 'SET_MAP_VIEWPORT_BOUNDS',
  SET_ERROR: 'SET_ERROR',
  CLEAR_ERROR: 'CLEAR_ERROR',
} as const;

const reducer = (state: DashboardState, action: DashboardAction): DashboardState => {
  switch (action.type) {
    case ActionTypes.UPDATE_MAP_FILTERS: {
      const next = { ...state.mapFilters, ...action.payload };
      // A water year chosen alone shows the whole year.
      if (
        'waterYear' in action.payload &&
        !('quarter' in action.payload) &&
        action.payload.waterYear !== state.mapFilters.waterYear
      ) {
        next.quarter = null;
      }
      return { ...state, mapFilters: next };
    }

    case ActionTypes.SELECT_LOCATION:
      return { ...state, selectedLocation: action.payload };

    case ActionTypes.SET_CDF_PLOT_METRIC:
      return {
        ...state,
        cdfPlots: {
          ...state.cdfPlots,
          [action.payload.plotId]: {
            ...state.cdfPlots[action.payload.plotId],
            metricName: action.payload.metricName,
          },
        },
      };

    case ActionTypes.SET_MAP_LOADED:
      return { ...state, mapLoaded: action.payload };

    case ActionTypes.SET_MAP_VIEWPORT_BOUNDS:
      return { ...state, mapViewportBounds: action.payload };

    case ActionTypes.SET_ERROR:
      return { ...state, error: action.payload };

    case ActionTypes.CLEAR_ERROR:
      return { ...state, error: null };

    default:
      return state;
  }
};

type DashboardContextValue = {
  state: DashboardState;
  dispatch: Dispatch<DashboardAction>;
};

const DashboardContext = createContext<DashboardContextValue | null>(null);

export const DashboardProvider = ({ children }: React.PropsWithChildren) => {
  const [state, dispatch] = useReducer(reducer, initialState);

  return (
    <DashboardContext.Provider value={{ state, dispatch }}>{children}</DashboardContext.Provider>
  );
};

export const useDashboard = () => {
  const context = useContext(DashboardContext);
  if (!context) {
    throw new Error('useDashboard must be used within the NWMD DashboardProvider');
  }
  return context;
};

export default DashboardContext;
