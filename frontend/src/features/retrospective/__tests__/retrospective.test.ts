import { describe, expect, it } from 'vitest';

import { mapMetrics, preferredSource, sourceMetrics, type Source } from '@/shared/evaluations';
import type { EvaluationSpec } from '@/shared/v1';

import { defaultSource } from '../hooks/useSelection';

const source = (slug: string, dataset: string): Source => ({
  key: `${slug}|${dataset}`,
  project: 'platform',
  slug,
  runId: 'r',
  spec: {} as EvaluationSpec,
  // retrospective_hourly's planned columns: the spec's `average` is `average_primary`.
  metrics: ['count', 'average_primary', 'relative_bias', 'kling_gupta_efficiency'],
  intervals: {},
  dataset,
});

describe('metrics', () => {
  it("read the planned columns, the map's first", () => {
    const nwm = source('retrospective_hourly', 'public.nwm30_retrospective');
    expect(sourceMetrics(nwm)).toEqual([
      'count',
      'average_primary',
      'relative_bias',
      'kling_gupta_efficiency',
    ]);
    expect(mapMetrics(nwm)).toContain('average_primary');
  });
});

describe('defaultSource', () => {
  it('prefers the NWM 3.0 retrospective, else the first', () => {
    const psu = source('retrospective_daily', 'public.psu_dhbv_hf');
    const nwm = source('retrospective_hourly', 'public.nwm30_retrospective');
    expect(defaultSource([psu, nwm])).toBe(nwm);
    expect(defaultSource([psu])).toBe(psu);
    expect(preferredSource([], 'x', 'y')).toBeUndefined();
  });
});
