import type { MapMetric } from '@/shared/types/maps';

export type AltHypothesisOperator = '=0' | '!=0' | '>0' | '<0' | '>1' | '<1';

/**
 * The map's selections, each a value of an NWMD evaluation's results columns. Undefined
 * until resolved against what the latest run's results hold (`useResolvedFilters`).
 */
export type NwmdMapFilters = {
  /** The evaluation and the secondary dataset in it (`sourceKey`). */
  configuration?: string;
  /** null: every water year (the `all` grouping). */
  waterYear?: string | null;
  /** null: the whole water year. */
  quarter?: string | null;
  /** The flow condition (`all`, `above_q85`, ...). */
  flow?: string;
  /** How each forecast's leads in a bin are reduced (`mean`, `min`, `max`). */
  stat?: string;
  leadTimeBin?: string;
  metricName?: MapMetric | null;
  altHypothesis95?: AltHypothesisOperator | null;
};

export type ViewportBounds = {
  west: number;
  south: number;
  east: number;
  north: number;
};
