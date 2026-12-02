import { describe, expect, it } from 'vitest';

import { coverageCells } from '../utils/coverage';

describe('coverageCells', () => {
  it('has a cell per month from the first to the last, empty where none', () => {
    const cells = coverageCells([
      { partition: '2024-12', rows: 31 },
      { partition: '2025-02', rows: 56 },
    ]);
    expect(cells.edges).toEqual(['2024-12-01', '2025-01-01', '2025-02-01', '2025-03-01']);
    expect(cells.rows).toEqual([31, 0, 56]);
    expect(cells.rowsPerDay).toEqual([1, null, 2]);
  });

  it('has a cell per year for year partitions, as rows per day', () => {
    const cells = coverageCells([
      { partition: '1979', rows: 365 },
      { partition: '1980', rows: 732 },
    ]);
    expect(cells.edges).toEqual(['1979-01-01', '1980-01-01', '1981-01-01']);
    expect(cells.rowsPerDay).toEqual([1, 2]); // 1980 is a leap year
  });

  it('is empty without partitions', () => {
    expect(coverageCells([])).toEqual({ edges: [], rowsPerDay: [], rows: [] });
  });
});
