/**
 * A person's settings (`/v1/me/preferences`), kept by the control plane so they follow
 * them across browsers: for now the units dashboards show values in (US customary, the
 * default, or metric). Changed from the Profile menu.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, call, keys, type components } from '@/shared/v1';

export type Preferences = components['schemas']['PreferencesOut'];
export type UnitSystem = NonNullable<Preferences['units']>;
export type Unit = components['schemas']['UnitOut'];

/** What a dimension is shown in when settings can't be read (the default system). */
const US_UNITS: Record<string, string> = {
  volume_flow: '[cft_i]/s',
  length: '[ft_i]',
  length_rate: '[in_i]/h',
  temperature: '[degF]',
};

export const usePreferences = () =>
  useQuery({
    queryKey: keys.preferences(),
    queryFn: () => call(() => api.GET('/v1/me/preferences')),
    staleTime: Infinity,
  });

/** Choose the unit system; every view reading in a preferred unit reads again. */
export const useSetUnitSystem = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (units: UnitSystem) =>
      call(() => api.PUT('/v1/me/preferences', { body: { units } })),
    onSuccess: (saved) => client.setQueryData(keys.preferences(), saved),
  });
};

/**
 * The unit (symbol) to show `dimension` in, e.g. `[cft_i]/s` for `volume_flow`: the
 * person's choice, undefined while it loads (gate reads on it, so they're made once).
 * A dimension the system doesn't list is shown as stored (undefined).
 */
export const usePreferredUnit = (dimension: string): string | undefined => {
  const { data, isError } = usePreferences();
  if (isError) return US_UNITS[dimension];
  return data?.unit_for[dimension];
};

/** The units defined (public), with their labels and conversions to SI. */
export const useUnits = () =>
  useQuery({
    queryKey: keys.units(),
    queryFn: () => call(() => api.GET('/v1/domains/units')),
    staleTime: Infinity,
  });

/** `value` in unit `from` as unit `to` (same dimension), through SI. */
export function convertValue(value: number, from: Unit, to: Unit): number {
  if (from.symbol === to.symbol) return value;
  return (value * from.to_si + from.offset - to.offset) / to.to_si;
}

/** Units some attributes are named in that the unit table doesn't define (areas). */
const MORE_UNITS: Unit[] = [
  {
    symbol: 'km2',
    dimension: 'area',
    to_si: 1e6,
    offset: 0,
    label: 'km²',
    aliases: [],
    description: null,
    project: null,
  },
  {
    symbol: 'mi2',
    dimension: 'area',
    to_si: 2589988.110336,
    offset: 0,
    label: 'mi²',
    aliases: [],
    description: null,
    project: null,
  },
];

/** A shown value and the label of the unit it's in. */
export type Measure = { text: string; label: string };

/**
 * Show a stored number, in unit `from` (a layer attribute named for its unit, e.g.
 * `q50_cms`), in the person's system: as `us` for US customary, else as stored.
 * Falls back to the stored unit when either unit isn't known.
 */
export const useMeasure = () => {
  const { data: preferences } = usePreferences();
  const { data: units } = useUnits();
  const bySymbol = new Map([...(units ?? []), ...MORE_UNITS].map((u) => [u.symbol, u]));
  const isUs = (preferences?.units ?? 'us') === 'us';
  const labelOf = (symbol: string) => bySymbol.get(symbol)?.label ?? symbol;
  return (value: unknown, from: string, us: string, digits = 1): Measure => {
    const number = value === null || value === undefined || value === '' ? NaN : Number(value);
    const source = bySymbol.get(from);
    const target = isUs ? bySymbol.get(us) : source;
    if (!source || !target)
      return { text: Number.isNaN(number) ? '—' : String(value), label: labelOf(from) };
    return {
      text: Number.isNaN(number) ? '—' : convertValue(number, source, target).toFixed(digits),
      label: target.label ?? target.symbol,
    };
  };
};
