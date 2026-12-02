/** What an evaluation's results can show: its metrics, and the source shown first. */

import type { MapMetric } from '@/shared/types/maps';
import { isMapMetric } from '@/shared/utils/mapMetrics';

import type { Source } from './sources';

/** A source's metric columns, those a map can color first. */
export const sourceMetrics = ({ metrics }: Source): string[] => [
  ...metrics.filter(isMapMetric),
  ...metrics.filter((m) => !isMapMetric(m)),
];

/** The metrics a map can color a source's results by. */
export const mapMetrics = (source: Source | undefined): MapMetric[] =>
  source ? source.metrics.filter(isMapMetric) : [];

/** The source to show first: the preferred evaluation's dataset if there, else the first. */
export const preferredSource = (sources: Source[], evaluation: string, dataset: string) =>
  sources.find((s) => s.slug === evaluation && s.dataset === dataset) ?? sources[0];
