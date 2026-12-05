import { describe, expect, it } from 'vitest';

import { axisRange, colorScale, DIVERGING, metricScale, quantile, SEQUENTIAL } from '../colorScale';

/** 98 ordinary places and two far outliers, as at continental scale. */
const withOutliers = (base: (i: number) => number, outliers: number[]) => [
  ...Array.from({ length: 98 }, (_, i) => base(i)),
  ...outliers,
];

describe('metricScale', () => {
  it('knows metrics through transforms, sides, summaries and skill', () => {
    expect(metricScale('nse')).toMatchObject({ diverging: true, center: 0, fixed: [-1, 1] });
    expect(metricScale('nash_sutcliffe_efficiency')).toEqual(metricScale('nse'));
    expect(metricScale('median_kling_gupta_efficiency_mod1').fixed).toEqual([-1, 1]);
    expect(metricScale('kge_log').center).toBeCloseTo(1 - Math.SQRT2);
    expect(metricScale('median_kge_2012').fixed).toEqual([-1, 1]);
    expect(metricScale('rmse_skill')).toMatchObject({ diverging: true, center: 0, fixed: [-1, 1] });
    expect(metricScale('rmse_ratio')).toMatchObject({
      diverging: true,
      center: 1,
      higherBetter: false,
    });
    expect(metricScale('mean_error')).toMatchObject({ diverging: true, center: 0 });
    expect(metricScale('multiplicative_bias').center).toBe(1);
    expect(metricScale('spread_skill_ratio').center).toBe(1);
    expect(metricScale('spread_skill_ratio').higherBetter).toBeUndefined(); // its own metric, not a ratio form
    expect(metricScale('pod')).toMatchObject({ diverging: false, fixed: [0, 1] });
    for (const c of ['rmse', 'mean_absolute_error', 'crps', 'max_value_primary', 'my_column']) {
      expect(metricScale(c).diverging).toBe(false);
      expect(metricScale(c).fixed).toBeUndefined();
    }
  });
});

describe('colorScale', () => {
  it('clips magnitudes to the 2nd to 98th percentile', () => {
    const values = withOutliers((i) => 10 + i, [5_000, 8_730]);
    const s = colorScale('rmse', values, 'auto', false);
    expect(s.ramp).toEqual(SEQUENTIAL.light);
    expect(s.lo).toBeCloseTo(
      quantile(
        [...values].sort((a, b) => a - b),
        0.02
      )
    );
    expect(s.hi).toBeLessThan(250); // interpolates a little toward the first outlier
    expect(s.above).toBe(2);
    expect(s.stops).toHaveLength(s.ramp.length);
  });

  it('fixes scores to their range around no skill', () => {
    const s = colorScale(
      'nse',
      withOutliers((i) => i / 100, [-3_000, -40]),
      'auto',
      false
    );
    expect([s.lo, s.hi, s.below]).toEqual([-1, 1, 2]);
    expect(s.ramp).toEqual(DIVERGING.light);
    expect(s.stops[3]).toBe(0); // the grey midpoint at no skill
    const kge = colorScale('kge', [0.2, 0.5], 'auto', false);
    expect(kge.stops[3]).toBeCloseTo(1 - Math.SQRT2);
  });

  it('centres signed errors and keeps them symmetric', () => {
    const s = colorScale(
      'mean_error',
      withOutliers((i) => i - 60, [-3_478, 900]),
      'auto',
      false
    );
    expect(s.stops[3]).toBe(0);
    expect(s.hi).toBe(-s.lo);
    expect(s.below + s.above).toBe(2);
  });

  it('puts better ratios on the blue side', () => {
    const s = colorScale('rmse_ratio', [0.5, 1, 2], 'auto', true);
    expect(s.ramp).toEqual([...DIVERGING.dark].reverse());
    expect(s.stops[3]).toBe(1);
  });

  it('spans every value in full range, and splits equal counts in quantiles', () => {
    const values = withOutliers((i) => i, [5_000, 8_730]);
    const full = colorScale('rmse', values, 'full', false);
    expect([full.lo, full.hi, full.below, full.above]).toEqual([0, 8_730, 0, 0]);
    const nse = colorScale('nse', [-3, 0.5, 0.9], 'full', false);
    expect([nse.lo, nse.hi]).toEqual([-3, 3]); // no fixed range, still centred

    const q = colorScale('rmse', values, 'quantile', false);
    expect(q.classes).toBe(true);
    expect(q.stops).toHaveLength(q.ramp.length - 1);
    expect(q.stops.at(-1)).toBeLessThan(100); // outliers sit in the last class
    const few = colorScale('rmse', [1, 1, 1, 2], 'quantile', false);
    expect(few.ramp).toHaveLength(few.stops.length + 1); // repeated breaks merge
  });
});

describe('axisRange', () => {
  const sorted = (v: number[]) => [...v].sort((a, b) => a - b);

  it('keeps a score within its range but no wider than the values', () => {
    const r = axisRange('kge', sorted(withOutliers((i) => 0.2 + i / 200, [-3_000, -40])), 'auto');
    expect([r.lo, r.below, r.above]).toEqual([0.2, 2, 0]);
    expect(r.hi).toBeCloseTo(0.2 + 97 / 200);
    expect(r.note).toBe('within -1 to 1');
  });

  it('clips other metrics to the 2nd to 98th percentile, and shows all on request', () => {
    const values = sorted(withOutliers((i) => 10 + i, [5_000, 8_730]));
    const auto = axisRange('rmse', values, 'auto');
    expect(auto).toMatchObject({
      lo: quantile(values, 0.02),
      hi: quantile(values, 0.98),
      above: 2,
    });
    expect(axisRange('kge', values, 'percentile').note).toBe('2nd to 98th percentile');
    expect(axisRange('rmse', values, 'full')).toMatchObject({
      lo: 10,
      hi: 8_730,
      below: 0,
      above: 0,
    });
  });

  it('falls back to percentiles when no score is in range, and to every value for one', () => {
    expect(axisRange('nse', [-9, -5, -2], 'auto').note).toBe('2nd to 98th percentile');
    expect(axisRange('rmse', [4], 'auto')).toMatchObject({ lo: 4, hi: 4, below: 0, above: 0 });
  });
});
