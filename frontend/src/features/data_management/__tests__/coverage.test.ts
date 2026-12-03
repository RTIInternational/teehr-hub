import { describe, expect, it } from 'vitest';

import { coverageGrid } from '../utils/coverage';

describe('coverageGrid', () => {
  it('has a column per month across every dataset, empty where one has none', () => {
    const grid = coverageGrid([
      { name: 'a', partitions: [{ partition: '2024-12', rows: 31 }] },
      { name: 'b', partitions: [{ partition: '2025-02', rows: 56 }] },
      { name: 'empty', partitions: [] },
    ]);
    expect(grid.edges).toEqual(['2024-12-01', '2025-01-01', '2025-02-01', '2025-03-01']);
    expect(grid.names).toEqual(['a', 'b', 'empty']);
    expect(grid.rowsPerDay).toEqual([
      [1, null, null],
      [null, null, 2],
      [null, null, null],
    ]);
    expect(grid.labels[0]).toEqual(['2024-12: 31 rows', '', '']);
  });

  it('fills a year partition’s months with the year’s rate', () => {
    const grid = coverageGrid([{ name: 'r', partitions: [{ partition: '1980', rows: 732 }] }]);
    expect(grid.edges).toHaveLength(13);
    expect(grid.edges[0]).toBe('1980-01-01');
    expect(grid.rowsPerDay[0]).toEqual(Array(12).fill(2)); // 1980 is a leap year
    expect(grid.labels[0][5]).toBe('1980: 732 rows');
  });

  it('is empty without partitions', () => {
    expect(coverageGrid([{ name: 'x', partitions: [] }]).edges).toEqual([]);
  });

  it('starts no earlier than 1980, or than the given month', () => {
    const datasets = [
      {
        name: 'long',
        partitions: [
          { partition: '1950-06', rows: 30 },
          { partition: '1980-02', rows: 29 },
        ],
      },
      { name: 'old', partitions: [{ partition: '1960', rows: 366 }] },
    ];
    const grid = coverageGrid(datasets);
    expect(grid.edges).toEqual(['1980-02-01', '1980-03-01']);
    expect(grid.rowsPerDay).toEqual([[1], [null]]);
    expect(coverageGrid(datasets, '1950-01').edges[0]).toEqual('1950-06-01');
    expect(coverageGrid([datasets[1]]).edges).toEqual([]);
  });
});
