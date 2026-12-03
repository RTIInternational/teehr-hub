import { describe, expect, it } from 'vitest';

import { compareValues } from '../DataTable';

const sorted = (values: (string | number | null)[], dir: 'asc' | 'desc') =>
  [...values].sort((a, b) => compareValues(a, b, dir));

describe('compareValues', () => {
  it('sorts numbers as numbers and text naturally', () => {
    expect(sorted([10, 9, 100], 'asc')).toEqual([9, 10, 100]);
    expect(sorted(['run 10', 'run 9', 'Run 1'], 'asc')).toEqual(['Run 1', 'run 9', 'run 10']);
  });

  it('keeps empty values last in either direction', () => {
    expect(sorted([2, null, 1], 'asc')).toEqual([1, 2, null]);
    expect(sorted([2, null, 1], 'desc')).toEqual([2, 1, null]);
    expect(sorted(['b', '', 'a'], 'desc')).toEqual(['b', 'a', '']);
  });

  it('orders ISO times by time', () => {
    expect(
      sorted(['2026-12-03T09:10:00Z', '2025-01-01T00:00:00Z', '2026-12-03T10:00:00Z'], 'desc')
    ).toEqual(['2026-12-03T10:00:00Z', '2026-12-03T09:10:00Z', '2025-01-01T00:00:00Z']);
  });
});
