import { describe, expect, it } from 'vitest';

import { mapMetrics, sourceMetrics, type Source } from '@/shared/evaluations';
import { leadTimeLabelStart, type EvaluationSpec } from '@/shared/v1';

import { defaultSource } from '../hooks/useSelection';

const SPEC = {
  aggregate: [
    {
      group_by: ['primary_series_key', 'secondary_dataset'],
      rollup: ['lead_time_bin'],
      metrics: [
        'count',
        'root_mean_standard_deviation_ratio',
        'relative_bias',
        'nash_sutcliffe_efficiency',
        'kling_gupta_efficiency',
      ],
    },
  ],
} as unknown as EvaluationSpec;

const source = (slug: string, dataset: string): Source => ({
  key: `${slug}|${dataset}`,
  project: 'platform',
  slug,
  runId: 'r',
  spec: SPEC,
  metrics: [
    'count',
    'root_mean_standard_deviation_ratio',
    'relative_bias',
    'nash_sutcliffe_efficiency',
    'kling_gupta_efficiency',
  ],
  intervals: {},
  dataset,
});

describe('metrics', () => {
  it("are the source's planned columns, those the map can color", () => {
    const fcst = source('fcst_nwm31_medium_range', 'public.nwm31_medium_range');
    expect(sourceMetrics(fcst)).toEqual([
      'count',
      'root_mean_standard_deviation_ratio',
      'relative_bias',
      'nash_sutcliffe_efficiency',
      'kling_gupta_efficiency',
    ]);
    expect(mapMetrics(fcst)).toEqual(sourceMetrics(fcst));
    expect(mapMetrics(undefined)).toEqual([]);
  });
});

describe('defaultSource', () => {
  it('prefers NWM 3.1 medium range, else the first', () => {
    const short = source('fcst_nwm31_short_range', 'public.nwm31_short_range');
    const medium = source('fcst_nwm31_medium_range', 'public.nwm31_medium_range');
    expect(defaultSource([short, medium])).toBe(medium);
    expect(defaultSource([short])).toBe(short);
  });
});

describe('leadTimeLabelStart', () => {
  it("reads where a bin starts, in hours (the metrics table's order and x)", () => {
    expect(leadTimeLabelStart('(0h, 6h]')).toBe(0);
    expect(leadTimeLabelStart('(102h, 108h]')).toBe(102);
    expect(leadTimeLabelStart('[30min, 1h)')).toBe(0.5);
    expect(leadTimeLabelStart('PT6H_PT12H')).toBeNaN();
  });
});
