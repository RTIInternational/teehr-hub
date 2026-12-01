import type { Feature, FeatureCollection, GeoJsonProperties, Point } from 'geojson';

import type { MapMetric } from '@/shared/types/maps';
import { isMapMetric } from '@/shared/utils/mapMetrics';

import type { AltHypothesisOperator } from '../types/maps';

/**
 * Compute CDF points for given locations by metric
 * @param {Object} locations - OGC locations returned from metrics endpoint
 * @param {string} metric - property/column name to use for CDF computation
 * @returns {array} an array of [x, y] points
 */
export const computeCdfData = (
  locations: Feature<Point, GeoJsonProperties>[],
  metric: MapMetric
) => {
  if (!Array.isArray(locations) || !metric) return [];

  const values = locations
    .map((location) => location?.properties?.[metric])
    .filter((value) => Number.isFinite(value));

  if (values.length === 0) return [];

  const sortedValues = values.toSorted((a, b) => a - b);
  const n = sortedValues.length;
  const cdfPoints = sortedValues.map((value, i) => [value, (i + 1.0) / n]);

  return cdfPoints;
};

const parseFiniteNumber = (value: number) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

const evaluateAltHypothesis = (lower: number, upper: number, operator: AltHypothesisOperator) => {
  switch (operator) {
    case '=0':
      return lower <= 0 && upper >= 0;
    case '!=0':
      return upper < 0 || lower > 0;
    case '>0':
      return lower > 0;
    case '<0':
      return upper < 0;
    case '>1':
      return lower > 1;
    case '<1':
      return upper < 1;
    default:
      return true;
  }
};

/**
 * Keep the locations whose metric's interval (`[low, high]` columns) supports the
 * alternative hypothesis.
 */
export const applyAltHypothesisFilter = (
  locations: FeatureCollection<Point>,
  [lowerKey, upperKey]: [string, string],
  altHypothesis95: AltHypothesisOperator
): FeatureCollection<Point> => ({
  ...locations,
  features: locations.features.filter((feature) => {
    const properties = feature.properties || {};
    const lower = parseFiniteNumber(properties[lowerKey]);
    const upper = parseFiniteNumber(properties[upperKey]);
    if (lower === null || upper === null) return false;
    return evaluateAltHypothesis(lower, upper, altHypothesis95);
  }),
});

export const NWMD_METRICS = new Set<MapMetric>([
  'multiplicative_bias',
  'relative_median',
  'relative_minimum',
  'relative_maximum',
  'relative_standard_deviation',
  'relative_bias',
  'nash_sutcliffe_efficiency',
  'kling_gupta_efficiency',
  'pearson_correlation',
]);

export const isNwmdMetric = (metric: string): metric is MapMetric => {
  return isMapMetric(metric) && NWMD_METRICS.has(metric);
};
