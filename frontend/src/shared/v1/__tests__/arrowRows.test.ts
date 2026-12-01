import { tableFromArrays, tableFromIPC, tableToIPC } from 'apache-arrow';
import { describe, expect, it } from 'vitest';

import { arrowRows } from '../reads';

describe('arrowRows', () => {
  it('gives plain rows: int64 as numbers, nulls kept, through an IPC stream', () => {
    const table = tableFromArrays({
      primary_series_key: ['usgs-1', 'usgs-2'],
      count: new BigInt64Array([3n, 40n]),
      relative_bias: new Float64Array([0.5, -0.25]),
    });
    const read = tableFromIPC(tableToIPC(table, 'stream'));
    expect(arrowRows(read)).toEqual([
      { primary_series_key: 'usgs-1', count: 3, relative_bias: 0.5 },
      { primary_series_key: 'usgs-2', count: 40, relative_bias: -0.25 },
    ]);
  });

  it('keeps nulls as null', () => {
    const read = tableFromIPC(
      tableToIPC(tableFromArrays({ x: [1.5, null] as (number | null)[] }), 'stream')
    );
    expect(arrowRows(read)).toEqual([{ x: 1.5 }, { x: null }]);
  });
});
