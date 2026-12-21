import { describe, expect, it } from 'vitest';

import { convertValue, type Unit } from '@/shared/preferences';
import { formatUnitName } from '@/shared/utils/formatters';
import { getMetricDisplay, getMetricLabel, isFlowMetric } from '@/shared/utils/mapMetrics';

const unit = (symbol: string, dimension: string, to_si: number, offset = 0): Unit => ({
  symbol,
  dimension,
  to_si,
  offset,
  label: null,
  aliases: [],
  description: null,
  project: null,
});

describe('unit labels', () => {
  it('shows the API’s UCUM symbols readably', () => {
    expect(formatUnitName('[cft_i]/s')).toBe('ft³/s');
    expect(formatUnitName('m3/s')).toBe('m³/s');
    expect(formatUnitName('Cel')).toBe('°C');
    expect(formatUnitName('[degF]')).toBe('°F');
    expect(formatUnitName('furlong')).toBe('furlong');
  });
});

describe('flow metrics on maps', () => {
  it('scale their stops and label to the unit read in', () => {
    expect(isFlowMetric('average_primary')).toBe(true);
    expect(getMetricDisplay('average_primary', 'm3/s')?.stops).toEqual([0, 1, 5, 20]);
    expect(getMetricDisplay('average_primary', '[cft_i]/s')?.stops).toEqual([0, 35, 177, 706]);
    expect(getMetricLabel('average_primary', '[cft_i]/s')).toBe('Mean Observed Flow (ft³/s)');
  });

  it('leave dimensionless metrics alone', () => {
    expect(isFlowMetric('kling_gupta_efficiency')).toBe(false);
    expect(getMetricLabel('kling_gupta_efficiency', '[cft_i]/s')).toBe(
      getMetricLabel('kling_gupta_efficiency')
    );
  });
});

describe('convertValue', () => {
  it('converts through SI, offsets included', () => {
    const cms = unit('m3/s', 'volume_flow', 1);
    const cfs = unit('[cft_i]/s', 'volume_flow', 0.028316846592);
    expect(convertValue(1, cms, cfs)).toBeCloseTo(35.3147, 4);
    const c = unit('Cel', 'temperature', 1, 273.15);
    const f = unit('[degF]', 'temperature', 5 / 9, 273.15 - (32 * 5) / 9);
    expect(convertValue(100, c, f)).toBeCloseTo(212, 9);
    expect(convertValue(0, c, f)).toBeCloseTo(32, 9);
  });
});
