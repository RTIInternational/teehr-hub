import { describe, expect, it } from 'vitest';

import { seriesAtGage, summarize, type InventoryRow } from '../utils/gageInventory';

describe('seriesAtGage', () => {
  it('adds the series crosswalked to the gage’s, either way', () => {
    const keys = seriesAtGage(
      new Map([
        ['usgs_series', ['usgs-1']],
        ['psu_series', ['usgs-1']],
      ]),
      [
        {
          leftTable: 'usgs_series',
          rightTable: 'nwm_series',
          rows: [
            { left_key: 'usgs-1', right_key: 'nwm-10' },
            { left_key: 'usgs-2', right_key: 'nwm-20' },
          ],
        },
        {
          leftTable: 'other_series',
          rightTable: 'psu_series',
          rows: [{ left_key: 'x-1', right_key: 'usgs-1' }],
        },
      ]
    );
    expect(Object.fromEntries([...keys].map(([t, k]) => [t, [...k]]))).toEqual({
      usgs_series: ['usgs-1'],
      psu_series: ['usgs-1'],
      nwm_series: ['nwm-10'],
      other_series: ['x-1'],
    });
  });
});

const row = (r: Partial<InventoryRow>): InventoryRow => ({
  series_key: 'a',
  month: null,
  rows: 0,
  first_value_time: null,
  last_value_time: null,
  first_reference_time: null,
  last_reference_time: null,
  members: null,
  ...r,
});

describe('summarize', () => {
  it('sums a dataset’s series: rows, the widest times, rows per month', () => {
    const got = summarize({ name: 'nwm', role: 'forecast' }, [
      row({ series_key: 'b', rows: 5, first_value_time: '2025-02-01T00:00:00+00:00', members: 3 }),
      row({ series_key: 'a', rows: 2, last_value_time: '2025-03-01T00:00:00+00:00', members: 1 }),
      row({ series_key: 'a', month: '2025-02-01', rows: 2 }),
      row({ series_key: 'b', month: '2025-02-01', rows: 4 }),
      row({ series_key: 'b', month: '2025-01-01', rows: 1 }),
    ]);
    expect(got).toMatchObject({
      seriesKeys: ['a', 'b'],
      rows: 7,
      firstValueTime: '2025-02-01T00:00:00+00:00',
      lastValueTime: '2025-03-01T00:00:00+00:00',
      members: 3,
      partitions: [
        { partition: '2025-01', rows: 1 },
        { partition: '2025-02', rows: 6 },
      ],
    });
  });

  it('is null without data at the gage', () => {
    expect(summarize({ name: 'x', role: 'observed' }, [])).toBeNull();
  });
});
