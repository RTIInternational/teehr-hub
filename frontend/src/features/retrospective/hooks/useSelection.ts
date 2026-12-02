import { useEffect } from 'react';

import { RETROSPECTIVE_DASHBOARD_DEFAULTS } from '@/config/dashboardDefaults';
import { mapMetrics, preferredSource, type Source } from '@/shared/evaluations';

import { ActionTypes, useDashboard } from '../DashboardContext';
import { useRetrospectiveSources } from '../queries/retrospective';

/** The source to show first: the preferred one if there, else the first. */
export const defaultSource = (sources: Source[]) =>
  preferredSource(
    sources,
    RETROSPECTIVE_DASHBOARD_DEFAULTS.preferredEvaluation,
    RETROSPECTIVE_DASHBOARD_DEFAULTS.preferredSecondary
  );

/** The sources, the map's (`configuration`), and the metrics it can be colored by. */
export const useSelection = () => {
  const { state } = useDashboard();
  const sources = useRetrospectiveSources();
  const source = sources.data?.find((s) => s.key === state.mapFilters.configuration);
  return {
    sources,
    source,
    metrics: mapMetrics(source?.spec),
    isLoading: sources.isLoading,
    error: sources.error,
  };
};

/**
 * Settle the map's filters: a source when there's none (or it's gone), and a metric
 * it has. Call once (the dashboard).
 */
export const useResolvedFilters = () => {
  const { state, dispatch } = useDashboard();
  const selection = useSelection();
  const { sources, source, metrics } = selection;
  const { metricName } = state.mapFilters;

  useEffect(() => {
    if (!sources.data) return;
    if (!source) {
      const first = defaultSource(sources.data);
      if (first)
        dispatch({ type: ActionTypes.UPDATE_MAP_FILTERS, payload: { configuration: first.key } });
      return;
    }
    if (!metricName || !metrics.includes(metricName)) {
      const preferred = RETROSPECTIVE_DASHBOARD_DEFAULTS.defaultMetricName;
      const next = metrics.find((m) => m === preferred) ?? metrics[0] ?? null;
      if (next !== metricName)
        dispatch({ type: ActionTypes.UPDATE_MAP_FILTERS, payload: { metricName: next } });
    }
  }, [sources.data, source, metrics, metricName, dispatch]);

  useEffect(() => {
    if (selection.error) {
      dispatch({ type: ActionTypes.SET_ERROR, payload: selection.error.message });
    }
  }, [selection.error, dispatch]);

  return selection;
};
