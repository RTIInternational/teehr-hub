import { describe, expect, it } from 'vitest';

import type { Row } from '@/shared/v1';

import {
  choose,
  filterRows,
  resolveWhere,
  unpinned,
  type DashboardSpec,
  type PanelSpec,
} from '../dashboard';
import {
  DASHBOARD_TEMPLATES,
  facets,
  levelFor,
  levels,
  metricOptions,
  valuesFor,
} from '../templates';

/** Results as teehr writes them with a rollup: per site and lead time, and per site
 * over all lead times (``(all)``), with bootstrap bounds and bookkeeping columns. */
const rows: Row[] = [];
for (const site of ['usgs-1', 'usgs-2', 'usgs-3'])
  for (const forecast of ['nwm', 'nwm_blend'])
    for (const lead of ['(0h, 6h]', '(6h, 12h]', '(all)']) {
      for (const flow of ['all', 'above_q85'])
        rows.push({
          primary_series_key: site,
          secondary_dataset: forecast,
          lead_time_bin: lead,
          flow,
          grouping: lead === '(all)' ? 'all' : 'lead_time_bin',
          run_id: 'r1',
          kling_gupta_efficiency: 0.5,
          kling_gupta_efficiency_q2_5: 0.4,
          nash_sutcliffe_efficiency: 0.3,
          count: 10,
        });
    }

const spec = {
  inputs: {
    primary: { dataset: 'public.usgs_inst_streamflow' },
    secondary: [
      { dataset: 'public.nwm31_short_range' },
      { generate: 'persistence', name: 'persistence' },
    ],
  },
  pair: { relation: 'public.usgs_nwm31' },
};
const input = { evaluation: 'nwm', rows, placed: true, spec };
const template = (id: string) => DASHBOARD_TEMPLATES.find((t) => t.id === id)!;
const shape = (s: DashboardSpec) => (s.panels ?? []).map((p) => `${p.id}:${p.type}`);

/** What each panel of a built dashboard leaves the viewer to choose on the panel itself. */
function leftOver(built: DashboardSpec): Record<string, string[]> {
  const { choices } = choose(built.variables ?? {}, () => rows, {});
  const out: Record<string, string[]> = {};
  for (const p of built.panels ?? []) {
    if (!p.source || !('evaluation' in p.source)) continue;
    const kept = filterRows(rows, resolveWhere(p.where, choices));
    expect(kept.length, `${p.id} draws rows`).toBeGreaterThan(0);
    const place = p.type === 'map' ? 'primary_series_key' : null;
    out[p.id] = unpinned(kept, p as PanelSpec, choices, place);
  }
  return out;
}

describe('rollup levels', () => {
  it('finds the coarsest level that keeps the columns asked for', () => {
    expect(levels(rows).map((l) => l.where)).toEqual([
      { grouping: 'lead_time_bin' },
      { grouping: 'all' },
    ]);
    expect(levelFor(rows, ['primary_series_key'])?.where).toEqual({ grouping: 'all' });
    expect(levelFor(rows, ['primary_series_key', 'lead_time_bin'])?.where).toEqual({
      grouping: 'lead_time_bin',
    });
    expect(levelFor(rows, ['rfc'])).toBeNull();
  });

  it('is all the rows when results have no grouping', () => {
    const flat = rows.filter((r) => r.grouping === 'all').map(({ grouping: _g, ...r }) => r);
    expect(levels(flat)).toEqual([{ rows: flat, where: {} }]);
  });

  it('leaves the columns that vary at a level, but not bookkeeping', () => {
    const level = levelFor(rows, ['primary_series_key'])!;
    expect(facets(level, ['primary_series_key'])).toEqual(['secondary_dataset', 'flow']);
  });

  it('offers metrics without counts or bootstrap bounds, the usual ones first', () => {
    expect(metricOptions(rows)).toEqual(['kling_gupta_efficiency', 'nash_sutcliffe_efficiency']);
  });
});

describe('dashboard templates', () => {
  it("reads a hydrograph's datasets from the spec, leaving generated references out", () => {
    expect(valuesFor(spec)).toEqual({
      primary: 'public.usgs_inst_streamflow',
      secondary: 'public.nwm31_short_range',
      relation: 'public.usgs_nwm31',
    });
    expect(
      valuesFor({ inputs: { primary: { dataset: 'o' }, secondary: { generate: 'persistence' } } })
    ).toBeNull();
  });

  it('overview: numbers, a map, the spread and a ranking, at one level', () => {
    const built = template('overview').build(input);
    expect(shape(built)).toEqual([
      'median:stat',
      'sites:stat',
      'about:text',
      'map:map',
      'spread:cdf',
      'ranking:table',
    ]);
    expect(built.variables?.forecast).toEqual({
      label: 'Forecast',
      from: { evaluation: 'nwm', column: 'secondary_dataset', where: { grouping: 'all' } },
    });
    expect(built.variables?.flow?.default).toBe('all');
    expect(built.panels?.find((p) => p.id === 'map')?.where).toEqual({
      grouping: 'all',
      secondary_dataset: '$forecast',
      flow: '$flow',
    });
  });

  it('sites: a map that picks one, its hydrograph, its lead times, its results', () => {
    const built = template('sites').build(input);
    expect(shape(built)).toEqual([
      'about:text',
      'map:map',
      'hydrograph:line',
      'lead:line',
      'site:table',
    ]);
    expect(built.panels?.find((p) => p.id === 'map')).toMatchObject({ select: '$gage' });
    expect(built.panels?.find((p) => p.id === 'hydrograph')?.source).toEqual({
      values: { ...valuesFor(spec), series: '$gage', period: 'P30D' },
    });
    expect(built.panels?.find((p) => p.id === 'lead')).toMatchObject({
      x: 'lead_time_bin',
      series: 'secondary_dataset',
      where: { grouping: 'lead_time_bin', flow: '$flow', primary_series_key: '$gage' },
    });
  });

  it('compare: a curve and colour per forecast', () => {
    const built = template('compare').build(input);
    expect(shape(built)).toEqual(['about:text', 'spread:cdf', 'against:scatter', 'results:table']);
    expect(built.variables?.against?.default).toBe('nash_sutcliffe_efficiency');
    expect(built.panels?.find((p) => p.id === 'spread')?.where).toEqual({
      grouping: 'all',
      flow: '$flow',
    });
  });

  it('builds panels that each draw one value per mark', () => {
    for (const t of DASHBOARD_TEMPLATES) {
      const left = leftOver(t.build(input));
      expect(Object.values(left).flat(), t.id).toEqual([]);
    }
  });

  it("says why a template doesn't suit the results", () => {
    expect(DASHBOARD_TEMPLATES.map((t) => t.unfit(input))).toEqual([null, null, null]);
    expect(template('sites').unfit({ ...input, placed: false })).toMatch(/aren't placed/);
    const one = { ...input, rows: rows.filter((r) => r.secondary_dataset === 'nwm') };
    expect(template('compare').unfit(one)).toMatch(/one forecast/);
    const noSites = { ...input, rows: rows.map(({ primary_series_key: _s, ...r }) => r) };
    expect(template('overview').unfit(noSites)).toMatch(/by site/);
  });
});
