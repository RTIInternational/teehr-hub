import { describe, expect, it } from 'vitest';

import { determinedBy, facets, intervalColumns, metricColumns } from '../results';

const rows = [
  {
    basin: 'millbrook',
    basin_name: 'Millbrook Run',
    state: 'VA',
    secondary_dataset: 'forecast',
    rmse: 3.1,
  },
  {
    basin: 'millbrook',
    basin_name: 'Millbrook Run',
    state: 'VA',
    secondary_dataset: 'simulation',
    rmse: 4.3,
  },
  {
    basin: 'riverside',
    basin_name: 'Riverside Basin',
    state: 'MD',
    secondary_dataset: 'forecast',
    rmse: 182,
  },
  {
    basin: 'riverside',
    basin_name: 'Riverside Basin',
    state: 'MD',
    secondary_dataset: 'simulation',
    rmse: 258,
  },
];

describe('determinedBy', () => {
  it('tells facts about a key from dimensions', () => {
    expect(determinedBy(rows, ['basin'], 'basin_name')).toBe(true);
    expect(determinedBy(rows, ['basin'], 'state')).toBe(true);
    expect(determinedBy(rows, ['basin'], 'secondary_dataset')).toBe(false);
    expect(determinedBy(rows, [], 'state')).toBe(false);
  });
});

describe('facets', () => {
  it('offers only combinations that exist', () => {
    const f = facets(rows, ['basin_name', 'state'], { basin_name: 'Millbrook Run', state: 'MD' });
    expect(f.options.state).toEqual(['VA']); // Millbrook Run is only in VA
    expect(f.selected).toEqual({ basin_name: 'Millbrook Run', state: 'VA' });
    expect(f.rows).toHaveLength(2);
  });
  it('keeps every row without selects', () => {
    expect(facets(rows, [], {}).rows).toHaveLength(4);
  });
});

describe('columns', () => {
  it('finds metrics and their intervals', () => {
    expect(metricColumns([{ g: 'a', rmse: 1, rmse_q2_5: 0.5, rmse_q97_5: 1.5 }], ['g'])).toEqual([
      'rmse',
    ]);
    expect(intervalColumns(['rmse', 'rmse_q2_5', 'rmse_q97_5', 'rmse_skill'], 'rmse')).toEqual([
      'rmse_q2_5',
      'rmse_q97_5',
    ]);
    expect(intervalColumns(['rmse'], 'rmse')).toBeNull();
  });
});
