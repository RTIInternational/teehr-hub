import { describe, expect, it } from 'vitest';

import {
  compareLeadTimeLabels,
  hoursLabel,
  leadTimeLabels,
  quantileSuffix,
  resultColumns,
  stageDimensions,
  type EvaluationSpec,
} from '../spec';

/** nwmd_nwm31_short_range (evaluations/platform), its fields and stage. */
const NWMD: EvaluationSpec = {
  version: 1,
  name: 'nwmd_nwm31_short_range',
  inputs: {
    primary: { dataset: 'public.usgs_inst_streamflow' },
    secondary: [
      { dataset: 'public.nwm31_short_range' },
      { dataset: 'public.nwm31_short_range_hawaii', filter: 'value_time > reference_time' },
    ],
  },
  pair: { relation: 'public.usgs_nwm31' },
  fields: [
    {
      name: 'lead_time_bin',
      fn: 'lead_time_bins',
      edges: ['PT0H', 'PT6H', 'PT12H'],
      closed: 'right',
    },
    { name: 'water_year', fn: 'calendar', part: 'water_year', of: 'reference_time' },
    { name: 'quarter', fn: 'calendar', part: 'quarter', of: 'reference_time' },
    {
      name: 'flow',
      fn: 'conditions',
      levels: { above_q85: 'primary_value > q85', above_q95: 'primary_value > q95' },
    },
  ],
  reduce: {
    by: ['primary_series_key', 'reference_time', 'lead_time_bin'],
    stats: ['mean', 'min', 'max'],
  },
  aggregate: [
    {
      group_by: ['primary_series_key', 'secondary_dataset', 'lead_time_bin', 'flow', 'stat'],
      rollup: ['water_year', 'quarter'],
      metrics: ['count', 'kling_gupta_efficiency'],
      bootstrap: { method: 'stationary', reps: 1000, quantiles: [0.025, 0.975] },
    },
  ],
};

describe('labels as the engine writes them', () => {
  it('formats durations in hours, else minutes', () => {
    expect(hoursLabel('PT0H')).toBe('0h');
    expect(hoursLabel('P1D')).toBe('24h');
    expect(hoursLabel('PT90M')).toBe('90min');
  });

  it('labels lead time bins by their closed side, open ends included', () => {
    const field = { name: 'b', fn: 'lead_time_bins' as const, edges: ['PT0H', 'PT6H', 'PT12H'] };
    expect(leadTimeLabels({ ...field, closed: 'right' })).toEqual([
      '(-inf, 0h]',
      '(0h, 6h]',
      '(6h, 12h]',
      '(12h, inf)',
    ]);
    expect(leadTimeLabels({ ...field, closed: 'left' })).toEqual([
      '(-inf, 0h)',
      '[0h, 6h)',
      '[6h, 12h)',
      '[12h, inf)',
    ]);
    expect(leadTimeLabels({ ...field, edges: null, width: 'PT6H' })).toBeNull();
  });

  it('orders lead time labels by time, not text', () => {
    const labels = ['(12h, 18h]', '(6h, 12h]', '(90min, 6h]', '(-inf, 0h]'];
    expect([...labels].sort(compareLeadTimeLabels)).toEqual([
      '(-inf, 0h]',
      '(90min, 6h]',
      '(6h, 12h]',
      '(12h, 18h]',
    ]);
  });

  it('names quantile columns', () => {
    expect(quantileSuffix(0.025)).toBe('q2_5');
    expect(quantileSuffix(0.975)).toBe('q97_5');
    expect(quantileSuffix(0.05)).toBe('q05');
  });
});

describe('stageDimensions', () => {
  it("gives each column the spec's values, in its order", () => {
    const dims = Object.fromEntries(stageDimensions(NWMD).map((d) => [d.column, d]));
    expect(dims.secondary_dataset.values).toEqual([
      'public.nwm31_short_range',
      'public.nwm31_short_range_hawaii',
    ]);
    expect(dims.lead_time_bin.values?.slice(1, 3)).toEqual(['(0h, 6h]', '(6h, 12h]']);
    expect(dims.flow.values).toEqual(['all', 'above_q85', 'above_q95']);
    expect(dims.stat.values).toEqual(['mean', 'min', 'max']);
    expect(dims.primary_series_key.values).toBeNull();
  });

  it('marks rolled-up columns and names the grouping sets', () => {
    const dims = Object.fromEntries(stageDimensions(NWMD).map((d) => [d.column, d]));
    expect(dims.water_year.rolledUp).toBe(true);
    expect(dims.quarter.rolledUp).toBe(true);
    expect(dims.flow.rolledUp).toBe(false);
    expect(dims.grouping.values).toEqual(['quarter', 'water_year', 'all']);
  });
});

describe('resultColumns', () => {
  it('pairs each bootstrapped metric with its interval columns', () => {
    const columns = [
      'count',
      'kling_gupta_efficiency',
      'kling_gupta_efficiency_q2_5',
      'kling_gupta_efficiency_q97_5',
    ];
    expect(resultColumns(NWMD.aggregate[0], columns)).toEqual({
      metrics: ['count', 'kling_gupta_efficiency'],
      intervals: {
        kling_gupta_efficiency: ['kling_gupta_efficiency_q2_5', 'kling_gupta_efficiency_q97_5'],
      },
    });
  });
});
