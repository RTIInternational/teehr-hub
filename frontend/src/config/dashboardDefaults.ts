/**
 * Dashboard default configuration settings
 *
 * These settings control the default selections when the dashboard loads.
 * Update these values as new configurations become available.
 */

export const RETROSPECTIVE_DASHBOARD_DEFAULTS = {
  // The evaluation (platform project) and secondary dataset shown first
  preferredEvaluation: 'retrospective_hourly',
  preferredSecondary: 'public.nwm30_retrospective',

  // Default metric for map coloring
  defaultMetricName: 'relative_bias',

  // The timeseries' first window (UTC): water year 2010, which the NWM retrospective and
  // the Penn State models both cover
  defaultStartDate: '2009-10-01T00:00',
  defaultEndDate: '2010-10-01T00:00',
};

export const FORECAST_DASHBOARD_DEFAULTS = {
  // The evaluation (platform project) and secondary dataset shown first
  preferredEvaluation: 'fcst_nwm31_medium_range',
  preferredSecondary: 'public.nwm31_medium_range',

  // Default metric for map coloring
  defaultMetricName: 'relative_bias',

  // Days of observations and forecasts the timeseries shows at first
  timeseriesDays: 10,
};

export const DATA_DASHBOARD_DEFAULTS = {
  // Placeholder for future default configuration/variable selections
};

export const NWMD_DASHBOARD_DEFAULTS = {
  // The evaluation (platform project) and secondary dataset shown first
  preferredEvaluation: 'nwmd_nwm31_medium_range',
  preferredSecondary: 'public.nwm31_medium_range',
  preferredFlow: 'all',
  preferredStat: 'mean',
  preferredLeadTimeBin: '(0h, 24h]',
  defaultMetricName: 'relative_bias',
};

/**
 * Helper function to select the best default from available options
 * @param {string|null} preferred - The preferred default value
 * @param {Array} available - Array of available options
 * @returns {string|null} The selected default
 */
export const selectDefault = <T>(preferred: T | null, available: T[]): T | null => {
  if (!Array.isArray(available) || available.length === 0) {
    return null;
  }

  // Explicit null preference means "use None" when it's an available option.
  if (preferred === null && available.includes(null as T)) {
    return null;
  }

  // If preferred value exists in available options, use it
  if (preferred !== null && preferred !== undefined && available.includes(preferred)) {
    return preferred;
  }

  // Otherwise fall back to first available option
  return available[0] ?? null;
};
