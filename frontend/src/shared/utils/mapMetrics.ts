import type { ExpressionSpecification } from 'maplibre-gl';

import type { MapMetric } from '@/shared/types/maps';
import type { LngLatTuple } from '@/shared/types/maps';
import { formatUnitName } from '@/shared/utils/formatters';

/** Metrics in streamflow's unit (stops below are in m³/s), shown in the person's unit. */
const FLOW_METRICS = new Set<string>(['average_primary']);
/** m³/s per unit, for the flow units a person can choose (US or metric). */
const M3S_PER: Record<string, number> = { 'm3/s': 1, '[cft_i]/s': 0.028316846592 };

/** True when the metric is a flow, in the unit its results were read in. */
export const isFlowMetric = (metric: string) => FLOW_METRICS.has(metric);

/**
 * How to show a metric. A flow metric's stops and label follow `unit`, the unit its
 * values were read in (the person's streamflow unit); other metrics have no unit.
 */
export const getMetricDisplay = (metric: keyof typeof metricDisplay, unit?: string) => {
  const display = metricDisplay[metric];
  const per = unit ? M3S_PER[unit] : undefined;
  if (!display || !per || !FLOW_METRICS.has(metric)) return display;
  return {
    ...display,
    label: `${display.label} (${formatUnitName(unit!)})`,
    stops: display.stops.map((stop) => Math.round(stop / per)),
  };
};

// Helper function to get metric label display name
export const getMetricLabel = (metric: keyof typeof metricDisplay, unit?: string) => {
  const display = getMetricDisplay(metric, unit);
  return display?.label || metric;
};

export const getMetricStops = (metric: keyof typeof metricDisplay, unit?: string) => {
  const display = getMetricDisplay(metric, unit);
  return display?.stops || undefined;
};

// Helper function for metric color expression
export const getMetricColorExpression = (metric: keyof typeof metricDisplay, unit?: string) => {
  if (!metric) return '#0d6efd';

  const display = getMetricDisplay(metric, unit);
  if (!display) return '#0d6efd';

  return [
    'interpolate',
    ['linear'],
    ['get', metric],
    ...display.stops.flatMap((stop, i) => [stop, display.colors[i]]),
  ] as ExpressionSpecification;
};

export const metricDisplay = {
  relative_bias: {
    label: 'Relative Bias',
    colors: ['#4575b4', '#91bfdb', '#e0f3f8', '#f7f7f7', '#fee090', '#fc8d59', '#d73027'],
    stops: [-1, -0.5, -0.1, 0, 0.1, 0.5, 1],
    stopLabels: [
      'Very Underpredicted',
      'Underpredicted',
      'Slightly Under',
      'No Bias',
      'Slightly Over',
      'Overpredicted',
      'Very Overpredicted',
    ],
  },
  relative_mean: {
    label: 'Relative Mean',
    colors: ['#4575b4', '#91bfdb', '#e0f3f8', '#f7f7f7', '#fee090', '#fc8d59', '#d73027'],
    stops: [0, 0.5, 0.9, 1, 1.1, 1.5, 2],
    stopLabels: [
      'Much Lower',
      'Lower',
      'Slightly Lower',
      'Near Match',
      'Slightly Higher',
      'Higher',
      'Much Higher',
    ],
  },
  multiplicative_bias: {
    label: 'Multiplicative Bias',
    colors: ['#4575b4', '#91bfdb', '#e0f3f8', '#f7f7f7', '#fee090', '#fc8d59', '#d73027'],
    stops: [0, 0.5, 0.9, 1, 1.1, 1.5, 2],
    stopLabels: [
      'Much Lower',
      'Lower',
      'Slightly Lower',
      'Near Match',
      'Slightly Higher',
      'Higher',
      'Much Higher',
    ],
  },
  relative_median: {
    label: 'Relative Median',
    colors: ['#4575b4', '#91bfdb', '#e0f3f8', '#f7f7f7', '#fee090', '#fc8d59', '#d73027'],
    stops: [0, 0.5, 0.9, 1, 1.1, 1.5, 2],
    stopLabels: [
      'Much Lower',
      'Lower',
      'Slightly Lower',
      'Near Match',
      'Slightly Higher',
      'Higher',
      'Much Higher',
    ],
  },
  relative_minimum: {
    label: 'Relative Minimum',
    colors: ['#4575b4', '#91bfdb', '#e0f3f8', '#f7f7f7', '#fee090', '#fc8d59', '#d73027'],
    stops: [0, 0.5, 0.9, 1, 1.1, 1.5, 2],
    stopLabels: [
      'Much Lower',
      'Lower',
      'Slightly Lower',
      'Near Match',
      'Slightly Higher',
      'Higher',
      'Much Higher',
    ],
  },
  relative_maximum: {
    label: 'Relative Maximum',
    colors: ['#4575b4', '#91bfdb', '#e0f3f8', '#f7f7f7', '#fee090', '#fc8d59', '#d73027'],
    stops: [0, 0.5, 0.9, 1, 1.1, 1.5, 2],
    stopLabels: [
      'Much Lower',
      'Lower',
      'Slightly Lower',
      'Near Match',
      'Slightly Higher',
      'Higher',
      'Much Higher',
    ],
  },
  relative_standard_deviation: {
    label: 'Relative Standard Deviation',
    colors: ['#4575b4', '#91bfdb', '#e0f3f8', '#f7f7f7', '#fee090', '#fc8d59', '#d73027'],
    stops: [0, 0.5, 0.9, 1, 1.1, 1.5, 2],
    stopLabels: [
      'Much Less Variable',
      'Less Variable',
      'Slightly Less Variable',
      'Similar Variability',
      'Slightly More Variable',
      'More Variable',
      'Much More Variable',
    ],
  },
  pearson_correlation: {
    label: 'Pearson Correlation',
    colors: ['#2166ac', '#92c5de', '#f7f7f7', '#f4a582', '#b2182b'],
    stops: [-1, -0.5, 0, 0.5, 1],
    stopLabels: [
      'Strong Negative',
      'Moderate Negative',
      'No Linear Correlation',
      'Moderate Positive',
      'Strong Positive',
    ],
  },
  nash_sutcliffe_efficiency: {
    label: 'Nash-Sutcliffe Efficiency',
    colors: ['#d73027', '#fc8d59', '#91bfdb', '#2166ac'],
    stops: [-1, 0.3, 0.7, 1],
    stopLabels: ['Poor', 'Fair', 'Good', 'Excellent'],
  },
  kling_gupta_efficiency: {
    label: 'Kling-Gupta Efficiency',
    colors: ['#d73027', '#fc8d59', '#91bfdb', '#2166ac'],
    stops: [-1, 0.3, 0.7, 1],
    stopLabels: ['Poor', 'Fair', 'Good', 'Excellent'],
  },
  // RSR: 0 is perfect; Moriasi et al. (2007) call <= 0.5 very good, > 0.7 unsatisfactory.
  root_mean_standard_deviation_ratio: {
    label: 'RMSE-Observations Std. Dev. Ratio',
    colors: ['#2166ac', '#91bfdb', '#fc8d59', '#d73027'],
    stops: [0, 0.5, 0.7, 2],
    stopLabels: ['Excellent', 'Good', 'Fair', 'Poor'],
  },
  count: {
    label: 'Count',
    colors: ['#ffffcc', '#a1dab4', '#41b6c4', '#225ea8'],
    stops: [0, 100, 500, 1000],
    stopLabels: ['Low', 'Medium', 'High', 'Very High'],
  },
  average_primary: {
    label: 'Mean Observed Flow',
    colors: ['#ffffcc', '#c2e699', '#78c679', '#238443'],
    stops: [0, 1, 5, 20],
    stopLabels: ['Low', 'Medium', 'High', 'Very High'],
  },
};

export const isMapMetric = (value: string): value is MapMetric => {
  return Object.prototype.hasOwnProperty.call(metricDisplay, value);
};

export function isLngLatTuple(value: readonly number[] | null | undefined): value is LngLatTuple {
  return (
    Array.isArray(value) &&
    value.length == 2 &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1])
  );
}
