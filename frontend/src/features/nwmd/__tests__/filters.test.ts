import { describe, expect, it } from 'vitest';

import type { Source } from '@/shared/evaluations';
import { resultColumns, type EvaluationSpec } from '@/shared/v1';

import { dashboardMetrics, periodFilter, resultsFilter, type SourceOptions } from '../queries/nwmd';
import { changes, quartersFor, resolveSelections } from '../utils/filters';

/** nwmd_nwm31_short_range's stage (evaluations/platform), less what isn't read here. */
const SPEC = {
  version: 1,
  name: 'nwmd_nwm31_short_range',
  inputs: {
    primary: { dataset: 'public.usgs_inst_streamflow' },
    secondary: [{ dataset: 'public.nwm31_short_range' }],
  },
  pair: { relation: 'public.usgs_nwm31' },
  reduce: { by: ['primary_series_key'], stats: ['mean', 'min', 'max'] },
  aggregate: [
    {
      group_by: ['primary_series_key', 'secondary_dataset', 'lead_time_bin', 'flow', 'stat'],
      rollup: ['water_year', 'quarter'],
      metrics: ['count', 'average', 'multiplicative_bias', 'relative_bias', 'pearson_correlation'],
      bootstrap: { quantiles: [0.025, 0.975], metrics: ['relative_bias', 'pearson_correlation'] },
    },
  ],
} as unknown as EvaluationSpec;

/** The stage's result columns as its plan names them (`average` is `average_primary`). */
const PLANNED = resultColumns(SPEC.aggregate[0], [
  'count',
  'average_primary',
  'multiplicative_bias',
  'relative_bias',
  'pearson_correlation',
  'relative_bias_q2_5',
  'relative_bias_q97_5',
  'pearson_correlation_q2_5',
  'pearson_correlation_q97_5',
]);

const SOURCE: Source = {
  key: 'nwmd_nwm31_short_range|public.nwm31_short_range',
  project: 'platform',
  slug: 'nwmd_nwm31_short_range',
  runId: 'r',
  spec: SPEC,
  ...PLANNED,
  dataset: 'public.nwm31_short_range',
};

const OPTIONS: SourceOptions = {
  waterYears: ['2027', '2026'],
  quarters: ['2026-Q3', '2026-Q4', '2027-Q1'],
  leadTimeBins: ['(0h, 6h]', '(6h, 12h]', '(12h, 18h]'],
  flows: ['all', 'above_q85'],
  stats: ['mean', 'min', 'max'],
  ...dashboardMetrics(SOURCE),
};

describe('dashboardMetrics', () => {
  it("keeps the dashboard's metrics among the planned columns, with their intervals", () => {
    expect(dashboardMetrics(SOURCE)).toEqual({
      metrics: ['multiplicative_bias', 'relative_bias', 'pearson_correlation'],
      intervals: {
        relative_bias: ['relative_bias_q2_5', 'relative_bias_q97_5'],
        pearson_correlation: ['pearson_correlation_q2_5', 'pearson_correlation_q97_5'],
      },
    });
  });
});

describe('resolveSelections', () => {
  it('starts on the latest period and the preferred defaults', () => {
    expect(resolveSelections({}, OPTIONS)).toEqual({
      waterYear: '2027',
      quarter: '2027-Q1',
      flow: 'all',
      stat: 'mean',
      leadTimeBin: '(0h, 6h]', // the preferred (0h, 24h] isn't offered, so the first bin
      metricName: 'relative_bias',
      altHypothesis95: null,
    });
  });

  it('keeps what the results have and replaces what they lack', () => {
    const current = {
      waterYear: '2026',
      quarter: null,
      flow: 'above_q99',
      stat: 'max',
      leadTimeBin: '(42h, 48h]',
      metricName: 'kling_gupta_efficiency' as const,
      altHypothesis95: '>0' as const,
    };
    expect(resolveSelections(current, OPTIONS)).toEqual({
      waterYear: '2026',
      quarter: null,
      flow: 'all',
      stat: 'max',
      leadTimeBin: '(0h, 6h]',
      metricName: 'relative_bias',
      altHypothesis95: '>0',
    });
  });

  it('drops the alternative hypothesis for a metric without intervals', () => {
    const current = {
      ...resolveSelections({}, OPTIONS),
      metricName: 'multiplicative_bias' as const,
    };
    expect(resolveSelections({ ...current, altHypothesis95: '>1' }, OPTIONS).altHypothesis95).toBe(
      null
    );
  });

  it('settles: resolving again changes nothing', () => {
    const once = resolveSelections({}, OPTIONS);
    expect(changes(once, resolveSelections(once, OPTIONS))).toBe(false);
  });
});

describe('quartersFor', () => {
  it("lists the water year's quarters after the whole year", () => {
    expect(quartersFor(OPTIONS.quarters, '2027')).toEqual([null, '2026-Q4', '2027-Q1']);
    expect(quartersFor(OPTIONS.quarters, null)).toEqual([null]);
  });
});

describe('filters', () => {
  it('select a period by its grouping set', () => {
    expect(periodFilter(null, null)).toBe("grouping = 'all'");
    expect(periodFilter('2027', null)).toBe("(grouping = 'water_year') AND (water_year = '2027')");
    expect(periodFilter('2027', '2026-Q4')).toBe(
      "(grouping = 'quarter') AND (quarter = '2026-Q4')"
    );
  });

  it("select a gage's rows across lead time bins", () => {
    const filters = {
      waterYear: null,
      quarter: null,
      flow: 'all',
      stat: 'mean',
      leadTimeBin: '(0h, 6h]',
    };
    expect(resultsFilter(SOURCE, filters, { location: 'usgs-01347000', leadTimeBin: null })).toBe(
      "(secondary_dataset = 'public.nwm31_short_range') AND (grouping = 'all') AND " +
        "(flow = 'all') AND (stat = 'mean') AND (primary_series_key = 'usgs-01347000')"
    );
  });
});
