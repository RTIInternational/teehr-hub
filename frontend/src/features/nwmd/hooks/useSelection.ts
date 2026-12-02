import { useEffect } from 'react';

import { useCrosswalk } from '@/shared/evaluations';

import { ActionTypes, useDashboard } from '../DashboardContext';
import { useNwmdSources, useSourceOptions } from '../queries/nwmd';
import { changes, defaultSource, resolveSelections } from '../utils/filters';

/**
 * The selected source (evaluation + secondary dataset), what its results can be
 * filtered to, and whether the map's filters are settled on those (`ready`: reads may
 * go out; before that a read would ask for rows that aren't there).
 */
export const useSelection = () => {
  const { state } = useDashboard();
  const sources = useNwmdSources();
  const source = sources.data?.find((s) => s.key === state.mapFilters.configuration);
  const options = useSourceOptions(source);
  const ready =
    !!source &&
    !!options.data &&
    !changes(state.mapFilters, resolveSelections(state.mapFilters, options.data));
  return {
    sources,
    source,
    options: options.data,
    ready,
    isLoading: sources.isLoading || options.isLoading,
    error: sources.error ?? options.error,
  };
};

/**
 * Settle the map's filters: pick a source when there's none (or it's gone), then keep
 * each selection the source's results have, else take its default. Call once (the
 * dashboard).
 */
export const useResolvedFilters = () => {
  const { state, dispatch } = useDashboard();
  const selection = useSelection();
  const { sources, source, options } = selection;

  useEffect(() => {
    if (!sources.data) return;
    if (!source) {
      const first = defaultSource(sources.data);
      if (first)
        dispatch({ type: ActionTypes.UPDATE_MAP_FILTERS, payload: { configuration: first.key } });
      return;
    }
    if (!options) return;
    const resolved = resolveSelections(state.mapFilters, options);
    if (changes(state.mapFilters, resolved)) {
      dispatch({ type: ActionTypes.UPDATE_MAP_FILTERS, payload: resolved });
    }
  }, [sources.data, source, options, state.mapFilters, dispatch]);

  useEffect(() => {
    if (selection.error) {
      dispatch({
        type: ActionTypes.SET_ERROR,
        payload: String(selection.error.message ?? selection.error),
      });
    }
  }, [selection.error, dispatch]);

  return selection;
};

/**
 * The selected source's forecast series for a gage (its crosswalk's right key). Read
 * from the source each time, not kept with the selected gage: configurations pair
 * gages through different crosswalks (e.g. `usgs_nwm30`, `usgs_nwm31`).
 */
export const useSecondaryKey = (primaryKey: string | undefined) => {
  const { source } = useSelection();
  const crosswalk = useCrosswalk(source?.spec.pair?.relation ?? undefined);
  return {
    key: primaryKey ? crosswalk.data?.get(primaryKey) : undefined,
    isLoading: crosswalk.isLoading,
  };
};
