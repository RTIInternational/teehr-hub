import { NWMD_DASHBOARD_DEFAULTS } from '@/config/dashboardDefaults';
import type { Source } from '@/shared/evaluations';
import type { MapMetric } from '@/shared/types/maps';
import { getWaterYearForQuarter } from '@/shared/utils/dates';

import type { SourceOptions } from '../queries/nwmd';
import type { NwmdMapFilters } from '../types/maps';

type Resolved = Required<
  Pick<
    NwmdMapFilters,
    'waterYear' | 'quarter' | 'flow' | 'stat' | 'leadTimeBin' | 'metricName' | 'altHypothesis95'
  >
>;

const latest = (values: string[]) => values.toSorted((a, b) => b.localeCompare(a))[0] ?? null;

const keepOr = <T>(current: T | undefined, available: T[], fallback: T | null): T | null =>
  current !== undefined && available.includes(current)
    ? current
    : fallback !== null && available.includes(fallback)
      ? fallback
      : (available[0] ?? null);

/** The quarters to choose from in a water year (null first: the whole year). */
export const quartersFor = (quarters: string[], waterYear: string | null | undefined) =>
  waterYear === null
    ? [null]
    : [null, ...quarters.filter((q) => !waterYear || getWaterYearForQuarter(q) === waterYear)];

/** The source to show first: the preferred one if there, else the first. */
export const defaultSource = (sources: Source[]) =>
  sources.find(
    (s) =>
      s.slug === NWMD_DASHBOARD_DEFAULTS.preferredEvaluation &&
      s.dataset === NWMD_DASHBOARD_DEFAULTS.preferredSecondary
  ) ?? sources[0];

/**
 * The selections to show for a source: each current one the source's results have,
 * else the preferred default (periods: the latest water year and quarter).
 */
export function resolveSelections(current: NwmdMapFilters, options: SourceOptions): Resolved {
  const d = NWMD_DASHBOARD_DEFAULTS;
  const waterYear =
    current.waterYear === null ||
    (current.waterYear && options.waterYears.includes(current.waterYear))
      ? current.waterYear
      : latest(options.waterYears);
  const quarters = quartersFor(options.quarters, waterYear);
  const quarter =
    current.quarter !== undefined && quarters.includes(current.quarter)
      ? current.quarter
      : latest(quarters.filter((q): q is string => q !== null));
  const metricName = keepOr(
    current.metricName ?? undefined,
    options.metrics,
    d.defaultMetricName as MapMetric
  );
  return {
    waterYear,
    quarter,
    flow: keepOr(current.flow, options.flows, d.preferredFlow) ?? undefined,
    stat: keepOr(current.stat, options.stats, d.preferredStat) ?? undefined,
    leadTimeBin:
      keepOr(current.leadTimeBin, options.leadTimeBins, d.preferredLeadTimeBin) ?? undefined,
    metricName,
    // An interval test needs the metric's intervals.
    altHypothesis95:
      metricName && options.intervals[metricName] ? (current.altHypothesis95 ?? null) : null,
  } as Resolved;
}

/** Whether `resolved` changes any of `current`'s selections. */
export const changes = (current: NwmdMapFilters, resolved: Resolved) =>
  (Object.keys(resolved) as (keyof Resolved)[]).some((k) => current[k] !== resolved[k]);
