/**
 * Utility functions for formatting variable names, units, and labels
 */

import type { Timeseries, TimeseriesFilters } from '@/shared/types/timeseries';

export const displayUnknown = (value: unknown) => {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  // oxlint-disable-next-line typescript/no-base-to-string
  return String(value);
};

/**
 * Format variable names from snake_case to Title Case with optional lookup overrides
 * @param {string} variableName - The variable name to format
 * @returns {string} Formatted variable name
 */
export const formatVariableName = (variableName?: string) => {
  if (!variableName) return 'Value';

  // Lookup table for variable name overrides
  const variableLookup: Record<string, string> = {
    streamflow_hourly_inst: 'Streamflow (Hourly Instantaneous)',
    streamflow_none_inst: 'Streamflow (Instantaneous)',
    streamflow_daily_mean: 'Streamflow (Daily Mean)',
    precipitation: 'Precipitation',
    temperature: 'Temperature',
    water_temperature: 'Water Temperature',
  };

  // Return override if exists, otherwise convert snake_case to Title Case
  return (
    variableLookup[variableName] ||
    variableName
      .split('_')
      .map((word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ')
  );
};

/**
 * Format unit names with lookup overrides for common units
 * @param {string} unitName - The unit name to format
 * @returns {string} Formatted unit name
 */
export const formatUnitName = (unitName: string | null) => {
  if (!unitName) return '';

  // Lookup table for unit overrides
  const unitLookup: Record<string, string> = {
    'm3/s': 'm³/s',
    'm^3/s': 'm³/s',
    cubic_meters_per_second: 'm³/s',
    cms: 'm³/s',
    cfs: 'ft³/s',
    cubic_feet_per_second: 'ft³/s',
    deg_c: '°C',
    celsius: '°C',
    deg_f: '°F',
    fahrenheit: '°F',
    millimeters: 'mm',
    inches: 'in',
    meters: 'm',
    feet: 'ft',
    // The v1 API's UCUM symbols (its units' labels).
    '[cft_i]/s': 'ft³/s',
    cel: '°C',
    '[degf]': '°F',
    '[ft_i]': 'ft',
    '[in_i]': 'in',
    '[in_i]/h': 'in/h',
    m3: 'm³',
  };

  // Return override if exists, otherwise return raw string
  return unitLookup[unitName.toLowerCase()] || unitName;
};

/**
 * Create a formatted Y-axis title with variable name and units
 * @param {Array} primaryData - Primary timeseries data
 * @param {Array} secondaryData - Secondary timeseries data
 * @param {Object} filters - Current filter settings
 * @returns {string} Formatted Y-axis title
 */
export const getYAxisTitle = (
  primaryData: Timeseries[],
  secondaryData: Timeseries[],
  filters?: TimeseriesFilters
) => {
  // Try to get unit from the data first
  let unit = null;
  let variable = null;

  if (primaryData?.length > 0 && primaryData[0]?.unit_name) {
    unit = primaryData[0].unit_name;
    variable = primaryData[0].variable_name || filters?.primary.variables[0];
  } else if (secondaryData?.length > 0 && secondaryData[0]?.unit_name) {
    unit = secondaryData[0].unit_name;
    variable = secondaryData[0].variable_name || filters?.secondary.variables[0];
  }

  // Format the variable and unit names
  const formattedVariable = formatVariableName(variable || filters?.secondary.variables[0]);
  const formattedUnit = formatUnitName(unit);

  // Return formatted title
  if (formattedUnit) {
    return `${formattedVariable} (${formattedUnit})`;
  }

  return formattedVariable;
};

type UnknownValueFormatOptions = {
  nullishText?: string;
  unserializableText?: string;
};

/**
 * Safely format unknown values for UI display without relying on implicit object stringification.
 */
export const formatUnknownValueForDisplay = (
  value: unknown,
  options: UnknownValueFormatOptions = {}
) => {
  const { nullishText = '', unserializableText = '[unserializable value]' } = options;

  if (value === null || value === undefined) return nullishText;

  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? nullishText : value.toISOString();
  }

  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return unserializableText;
    }
  }

  if (typeof value === 'symbol') {
    return value.description ? `Symbol(${value.description})` : 'Symbol';
  }

  if (typeof value === 'function') {
    return '[function]';
  }

  return unserializableText;
};

// A number to `digits` significant digits, in exponent form when very small so it never shows as 0
export const formatSignificant = (value: number, digits = 3): string =>
  value !== 0 && Math.abs(value) < 1e-3
    ? value.toExponential(digits - 1)
    : Number(value.toPrecision(digits)).toString();
