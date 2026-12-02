/** What an evaluation's results can show: its metrics, and the source shown first. */

import type { MapMetric } from '@/shared/types/maps';
import { isMapMetric } from '@/shared/utils/mapMetrics';
import type { EvaluationSpec } from '@/shared/v1';

import type { Source } from './sources';

/** The metrics a spec's first stage computes, those a map can color first. */
export function specMetrics(spec: EvaluationSpec): string[] {
  const metrics = spec.aggregate[0].metrics.filter((m): m is string => typeof m === 'string');
  return [...metrics.filter(isMapMetric), ...metrics.filter((m) => !isMapMetric(m))];
}

/** The metrics a map can color a spec's results by. */
export const mapMetrics = (spec: EvaluationSpec | undefined): MapMetric[] =>
  spec ? specMetrics(spec).filter(isMapMetric) : [];

/** The source to show first: the preferred evaluation's dataset if there, else the first. */
export const preferredSource = (sources: Source[], evaluation: string, dataset: string) =>
  sources.find((s) => s.slug === evaluation && s.dataset === dataset) ?? sources[0];
