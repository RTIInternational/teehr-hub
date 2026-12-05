import { describe, expect, it } from 'vitest';

import type { DashboardSpec } from './dashboard';
import { omitEmpty, renameVariable, rewrite, typedBound, variableFor } from './editing';

const spec = (over: Partial<DashboardSpec> = {}): DashboardSpec => ({
  title: 'T',
  panels: [],
  ...over,
});

describe('renameVariable', () => {
  it('renames the variable and every whole $name, not longer names', () => {
    const d = spec({
      variables: { metric: { options: ['kge'] }, metric2: { options: ['nse'] } },
      panels: [
        {
          id: 'a',
          type: 'bar',
          title: '$metric and $metric2',
          y: '$metric',
          layout: { x: 0, y: 0, w: 6, h: 4 },
        },
      ],
    });
    const next = renameVariable(d, 'metric', 'score');
    expect(Object.keys(next.variables ?? {})).toEqual(['score', 'metric2']);
    expect(next.panels?.[0].title).toBe('$score and $metric2');
    expect(next.panels?.[0].y).toBe('$score');
  });
});

describe('variableFor', () => {
  it('names a column briefly and avoids names taken', () => {
    expect(variableFor(spec(), 'secondary_dataset')).toBe('forecast');
    expect(variableFor(spec(), 'lead_time_bin')).toBe('lead_time');
    expect(variableFor(spec({ variables: { series: {} } }), 'primary_series_key')).toBe('series2');
  });
});

describe('omitEmpty', () => {
  it('drops undefined, empty strings and empty lists', () => {
    expect(omitEmpty({ a: undefined, b: '', c: [], d: 0, e: false, f: 'x' })).toEqual({
      d: 0,
      e: false,
      f: 'x',
    });
  });
});

describe('rewrite', () => {
  const where = { secondary_dataset: '$forecast', kge: { min: -1 } };
  it('replaces the value filters and keeps the ranges', () => {
    expect(rewrite(where, false, [['lead', '1']])).toEqual({ kge: { min: -1 }, lead: '1' });
  });
  it('replaces the ranges and keeps the value filters', () => {
    expect(rewrite(where, true, [])).toEqual({ secondary_dataset: '$forecast' });
  });
  it('is undefined when nothing is left', () => {
    expect(rewrite({ kge: { min: 0 } }, true, [])).toBeUndefined();
  });
});

describe('typedBound', () => {
  it('reads a number, a variable, or nothing', () => {
    expect(typedBound(' -0.5 ')).toBe(-0.5);
    expect(typedBound('$low')).toBe('$low');
    expect(typedBound('  ')).toBeUndefined();
  });
});
