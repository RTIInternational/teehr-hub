import { describe, expect, it } from 'vitest';

import {
  cdfCurves,
  describeRange,
  choose,
  DASHBOARD_TEMPLATES,
  datasetPath,
  duplicate,
  durationMs,
  fill,
  filterRows,
  linesOf,
  markdown,
  newPanelId,
  placeBelow,
  plotRows,
  reduce,
  resolveWhere,
  sortRows,
  splitWhere,
  starterFrom,
  unpinned,
  valuesFor,
  withLayout,
  type DashboardSpec,
  type PanelSpec,
} from '../dashboard';

const rows = [
  {
    rfc: 'SERFC',
    primary_series_key: 'usgs-1',
    secondary_dataset: 'nwm',
    lead_time_bin: '[6h, 12h)',
    kge: 0.5,
    kge_q05: 0.4,
    kge_q95: 0.6,
  },
  {
    rfc: 'SERFC',
    primary_series_key: 'usgs-1',
    secondary_dataset: 'nwm',
    lead_time_bin: '[0h, 6h)',
    kge: 0.8,
    kge_q05: 0.7,
    kge_q95: 0.9,
  },
  {
    rfc: 'SERFC',
    primary_series_key: 'usgs-2',
    secondary_dataset: 'persistence',
    lead_time_bin: '[0h, 6h)',
    kge: 0.6,
    kge_q05: 0.5,
    kge_q95: 0.7,
  },
  {
    rfc: 'NCRFC',
    primary_series_key: 'usgs-3',
    secondary_dataset: 'nwm',
    lead_time_bin: '[0h, 6h)',
    kge: null,
    kge_q05: null,
    kge_q95: null,
  },
];

describe('variables', () => {
  it('fill in titles and filters; $name alone is every chosen value', () => {
    const choices = { rfc: ['SERFC'], gage: ['usgs-1', 'usgs-2'] };
    expect(fill('KGE in $rfc for $gage, $nope', choices)).toBe(
      'KGE in SERFC for usgs-1, usgs-2, $nope'
    );
    expect(fill('$gage', { gage: [] })).toBe('$gage'); // no choice yet: nothing to ask for
    expect(resolveWhere({ primary_series_key: '$gage', rfc: '$rfc' }, choices)).toEqual({
      primary_series_key: ['usgs-1', 'usgs-2'],
      rfc: ['SERFC'],
    });
    expect(filterRows(rows, { rfc: ['SERFC'], secondary_dataset: ['nwm'] })).toHaveLength(2);
  });

  it("ranges keep a column's numbers within bounds, which may be variables", () => {
    const where = resolveWhere(
      { kge: { min: '$floor', max: 0.7 }, rfc: 'SERFC' },
      { floor: ['0.55'] }
    );
    expect(where).toEqual({ kge: { min: 0.55, max: 0.7 }, rfc: ['SERFC'] });
    expect(filterRows(rows, where).map((r) => r.kge)).toEqual([0.6]); // the null KGE is left out too
    const { equal, ranges } = splitWhere(where);
    expect([equal, ranges]).toEqual([{ rfc: ['SERFC'] }, { kge: { min: 0.55, max: 0.7 } }]);
    // A bound that isn't a number (an unchosen variable) limits nothing.
    expect(filterRows(rows, resolveWhere({ kge: { min: '$floor' } }, {}))).toHaveLength(4);
    expect(describeRange({ min: -10 })).toBe('from -10');
    expect(describeRange({ min: 0, max: 1 })).toBe('from 0 to 1');
  });

  it("a range doesn't pin a grouping column to one value", () => {
    const cdf = { id: 'c', type: 'cdf', x: 'kge', layout: { x: 0, y: 0, w: 4, h: 4 } } as PanelSpec;
    expect(unpinned(rows, { ...cdf, where: { lead_time_bin: '[0h, 6h)' } }, {})).not.toContain(
      'lead_time_bin'
    );
    expect(unpinned(rows, { ...cdf, where: { kge: { min: 0 } } }, {})).toContain('lead_time_bin');
  });

  it('cascade: options come from rows the earlier choices leave, picks are kept when valid', () => {
    const variables = {
      rfc: { from: { evaluation: 'e', column: 'rfc' }, default: 'SERFC' },
      gage: {
        from: { evaluation: 'e', column: 'primary_series_key', where: { rfc: '$rfc' } },
        multi: true,
      },
      metric: { options: ['kge', 'nse'], default: 'nse' },
    };
    const { choices, options } = choose(variables, () => rows, { gage: ['usgs-2', 'usgs-3'] });
    expect(options.gage).toEqual(['usgs-1', 'usgs-2']);
    expect(choices).toEqual({ rfc: ['SERFC'], gage: ['usgs-2'], metric: ['nse'] });
    expect(choose(variables, () => rows, { rfc: ['NCRFC'] }).choices.gage).toEqual(['usgs-3']);
  });
});

describe('plotRows', () => {
  const panel: PanelSpec = { id: 'p', type: 'line', layout: { x: 0, y: 0, w: 6, h: 4 } };

  it('puts an ordered grouping across, the forecast as series, intervals as bands', () => {
    const shown = plotRows(
      filterRows(rows, { rfc: ['SERFC'] }).filter((r) => r.primary_series_key === 'usgs-1'),
      panel,
      {}
    );
    expect(shown.x).toEqual(['[0h, 6h)', '[6h, 12h)']);
    expect(shown.series).toEqual([
      { name: 'nwm', values: [0.8, 0.5], lo: [0.7, 0.4], hi: [0.9, 0.6] },
    ]);
    expect(shown.yLabel).toBe('KGE');
  });

  it("follows the panel's x, y and series, and leaves intervals out when asked", () => {
    const shown = plotRows(
      rows,
      { ...panel, type: 'bar', x: 'primary_series_key', y: '$m', series: 'rfc', interval: false },
      { m: ['kge'] }
    );
    expect(shown.x).toEqual(['usgs-1', 'usgs-2', 'usgs-3']);
    expect(shown.series.map((s) => s.name)).toEqual(['NCRFC', 'SERFC']);
    expect(shown.series[0].lo).toBeUndefined();
  });
});

describe('helpers', () => {
  it('reduce, sort, durations and dataset paths', () => {
    expect(reduce([3, 1, null, 2])).toBe(2);
    expect(reduce([3, 1, null, 2], 'count')).toBe(3);
    expect(reduce([1, 2], 'mean')).toBe(1.5);
    expect(reduce([null], 'max')).toBeNull();
    expect(sortRows(rows, { kge: 'desc' }, 2).map((r) => r.kge)).toEqual([0.8, 0.6]);
    expect(sortRows(rows, { kge: 'asc' }).map((r) => r.kge)).toEqual([0.5, 0.6, 0.8, null]);
    expect(durationMs('P30D')).toBe(30 * 86_400_000);
    expect(durationMs('PT1H30M')).toBe(5_400_000);
    expect(durationMs('30d')).toBeNull();
    expect(durationMs('2 weeks')).toBeNull();
    expect(datasetPath('public.usgs_streamflow', 'p')).toBe(
      '/v1/projects/public/datasets/usgs_streamflow'
    );
    expect(datasetPath('load_actual', 'p')).toBe('/v1/projects/p/datasets/load_actual');
  });
});

describe('markdown', () => {
  it('reads headings, lists, paragraphs and safe inline marks', () => {
    const blocks = markdown(
      '## Notes\nSome **bold** and `code`.\nStill the same paragraph.\n\n- one\n- [two](https://x.org) [bad](javascript:void)'
    );
    expect(blocks.map((b) => b.kind)).toEqual(['h', 'p', 'ul']);
    const list = blocks[2] as { kind: 'ul'; items: { text: string; href?: string }[][] };
    expect(list.items[1]).toEqual([
      { text: 'two', href: 'https://x.org' },
      { text: ' ' },
      { text: 'bad' },
    ]);
    const para = blocks[1] as { kind: 'p'; inline: { text: string; bold?: boolean }[] };
    expect(para.inline.find((s) => s.bold)?.text).toBe('bold');
  });
});

describe('linesOf', () => {
  it("draws each dataset's series, and a forecast's issues as one group, observed first", () => {
    const row = (dataset: string, t: number, value: number, issue: string | null = null) => ({
      dataset,
      series_key: dataset === 'public.usgs' ? 'usgs-1' : 'nwm-9',
      reference_time: issue,
      member: null,
      value_time: new Date(Date.UTC(2026, 10, 1, t)).toISOString(),
      value,
      unit: '[cft_i]/s',
    });
    const rows = [
      row('public.nwm', 2, 5, '2026-11-01T01:00:00Z'),
      row('public.nwm', 3, 6, '2026-11-01T00:00:00Z'),
      row('public.usgs', 1, 1),
      row('public.usgs', 2, 2),
    ];
    const lines = linesOf(rows, {
      primary: 'public.usgs',
      secondary: 'public.nwm',
      series: '$gage',
    });
    expect(lines.series.map((s) => [s.name.split(' ')[0], s.group, s.shade])).toEqual([
      ['usgs', undefined, undefined],
      ['nwm', 'nwm', 0.5],
      ['nwm', 'nwm', 1],
    ]);
    expect(lines.positions).toHaveLength(3);
    expect(lines.series[0].values).toEqual([1, 2, null]);
    expect(lines.yLabel).toBe('Value ([cft_i]/s)');
  });
});

describe('editing', () => {
  const panel = (id: string, x: number, y: number, w: number, h: number): PanelSpec => ({
    id,
    type: 'table',
    layout: { x, y, w, h },
  });
  const panels = [panel('table', 0, 0, 6, 4), panel('map', 6, 0, 6, 8)];

  it('places new panels below the others, with unused IDs', () => {
    expect(placeBelow(panels)).toEqual({ x: 0, y: 8, w: 6, h: 6 });
    expect(placeBelow([])).toEqual({ x: 0, y: 0, w: 6, h: 6 });
    expect(newPanelId(panels, 'line')).toBe('line');
    expect(newPanelId([...panels, panel('table_2', 0, 0, 1, 1)], 'table')).toBe('table_3');
  });

  it("takes the grid's positions, keeping unmoved panels as they were", () => {
    const moved = withLayout(panels, [
      { i: 'table', x: 0, y: 0, w: 6, h: 4 },
      { i: 'map', x: 0, y: 4, w: 12, h: 8 },
    ]);
    expect(moved[0]).toBe(panels[0]);
    expect(moved[1].layout).toEqual({ x: 0, y: 4, w: 12, h: 8 });
  });

  it('duplicates a panel below the others', () => {
    const out = duplicate(panels, 'map');
    expect(out.map((p) => p.id)).toEqual(['table', 'map', 'map_2']);
    expect(out[2].layout).toEqual({ x: 0, y: 8, w: 6, h: 8 });
  });
});

describe('a dashboard from a run', () => {
  it('chooses a metric and forecast, and shows lead time, places and the table', () => {
    const spec = starterFrom('nwm-vs-usgs', rows, true);
    expect(spec.title).toBe('nwm-vs-usgs');
    expect(spec.variables?.metric).toEqual({ label: 'Metric', options: ['kge'], default: 'kge' });
    expect(spec.variables?.forecast?.from).toEqual({
      evaluation: 'nwm-vs-usgs',
      column: 'secondary_dataset',
    });
    const ids = (spec.panels ?? []).map((p) => `${p.id}:${p.type}`);
    expect(ids).toEqual(['headline:stat', 'about:text', 'map:map', 'across:line', 'results:table']);
    const across = spec.panels?.find((p) => p.id === 'across');
    expect(across).toMatchObject({ x: 'lead_time_bin', y: '$metric', series: 'secondary_dataset' });
    expect(across && 'where' in across).toBe(false);
  });

  it('uses a bar by category when results have no places or order', () => {
    const flat = rows
      .map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'lead_time_bin')))
      .filter((r) => r.secondary_dataset === 'nwm');
    const spec = starterFrom('e', flat, false);
    expect(spec.variables?.forecast).toBeUndefined();
    const bar = spec.panels?.find((p) => p.type === 'bar');
    expect(bar).toMatchObject({ x: 'rfc', layout: { x: 0, y: 3, w: 12, h: 8 } });
  });
});

describe('dashboard templates', () => {
  const spec = {
    inputs: {
      primary: { dataset: 'public.usgs_streamflow' },
      secondary: [
        { dataset: 'public.nwm31_short_range' },
        { generate: 'persistence', name: 'persistence' },
      ],
    },
    pair: { relation: 'public.usgs_nwm31_crosswalk' },
  };
  const input = { evaluation: 'nwm-vs-usgs', rows, placed: true, spec };
  const template = (id: string) => DASHBOARD_TEMPLATES.find((t) => t.id === id)!;
  const shape = (s: DashboardSpec) => (s.panels ?? []).map((p) => `${p.id}:${p.type}`);

  it("reads a hydrograph's datasets from the spec, leaving generated references out", () => {
    expect(valuesFor(spec)).toEqual({
      primary: 'public.usgs_streamflow',
      secondary: 'public.nwm31_short_range',
      relation: 'public.usgs_nwm31_crosswalk',
    });
    expect(
      valuesFor({ inputs: { primary: { dataset: 'o' }, secondary: { generate: 'persistence' } } })
    ).toBeNull();
  });

  it('explores sites: a map that picks one, its hydrograph and its results', () => {
    const built = template('sites').build(input);
    expect(shape(built)).toEqual(['about:text', 'map:map', 'hydrograph:line', 'site:table']);
    expect(built.variables?.gage).toEqual({
      label: 'Site',
      from: { evaluation: 'nwm-vs-usgs', column: 'primary_series_key' },
    });
    expect(built.panels?.find((p) => p.id === 'map')).toMatchObject({
      select: '$gage',
      color: '$metric',
    });
    const hydrograph = built.panels?.find((p) => p.id === 'hydrograph');
    expect(hydrograph?.source).toEqual({
      values: { ...valuesFor(spec), series: '$gage', period: 'P30D' },
    });
    expect(built.panels?.find((p) => p.id === 'site')?.where).toEqual({
      primary_series_key: '$gage',
    });
  });

  it('compares forecasts across lead time and over sites', () => {
    const built = template('compare').build(input);
    expect(shape(built)).toEqual(['about:text', 'across:line', 'spread:cdf', 'results:table']);
    expect(built.panels?.find((p) => p.id === 'across')).toMatchObject({
      x: 'lead_time_bin',
      series: 'secondary_dataset',
    });
  });

  it("says why a template doesn't suit the results", () => {
    expect(DASHBOARD_TEMPLATES.map((t) => t.unfit(input))).toEqual([null, null, null]);
    expect(template('sites').unfit({ ...input, placed: false })).toMatch(/aren't placed/);
    const one = { ...input, rows: rows.filter((r) => r.secondary_dataset === 'nwm') };
    expect(template('compare').unfit(one)).toMatch(/one forecast/);
  });
});

describe('one value per mark', () => {
  const panel = (p: Partial<PanelSpec>): PanelSpec => ({
    id: 'p',
    type: 'line',
    layout: { x: 0, y: 0, w: 6, h: 6 },
    ...p,
  });

  it('asks a line panel to choose what varies at one point', () => {
    // x is the lead time, lines are forecasts: each point still has several gages.
    expect(unpinned(rows, panel({}), {})).toEqual(['rfc', 'primary_series_key']);
    // A where on the gage fixes it (and the region, which follows from it).
    expect(
      unpinned(rows, panel({ where: { primary_series_key: '$gage' } }), { gage: ['usgs-1'] })
    ).toEqual(['rfc']);
  });

  it('asks a map for what varies at one place', () => {
    expect(unpinned(rows, panel({ type: 'map' }), {}, 'primary_series_key')).toEqual([
      'lead_time_bin',
    ]); // each gage has one forecast here
    expect(unpinned(rows, panel({ type: 'map' }), {}, null)).toEqual([]);
  });

  it('pools a number over gages only, unless told otherwise', () => {
    const stat = panel({ type: 'stat', value: { column: 'kge' } });
    expect(unpinned(rows, stat, {})).toEqual(['rfc', 'secondary_dataset', 'lead_time_bin']);
    const regions = panel({
      type: 'stat',
      value: { column: 'kge', over: ['rfc', 'primary_series_key'] },
    });
    expect(unpinned(rows, regions, {})).toEqual(['secondary_dataset', 'lead_time_bin']);
  });

  it('draws a CDF curve per forecast over gages, one lead time at a time', () => {
    const cdf = panel({ type: 'cdf', x: 'kge' });
    expect(unpinned(rows, cdf, {})).toEqual(['lead_time_bin']); // the region follows the gage
    const first = rows.filter((r) => r.lead_time_bin === '[0h, 6h)');
    const { column, curves } = cdfCurves(first, cdf, {});
    expect(column).toBe('kge');
    // usgs-3 has no KGE, so nwm's curve is one gage.
    expect(curves).toEqual([
      { name: 'nwm', x: [0.8], y: [1], text: ['usgs-1'] },
      { name: 'persistence', x: [0.6], y: [1], text: ['usgs-2'] },
    ]);
    const pooled = cdfCurves(
      rows,
      panel({
        type: 'cdf',
        x: 'kge',
        series: 'rfc',
        over: ['primary_series_key', 'lead_time_bin'],
      }),
      {}
    );
    expect(pooled.curves[0]).toEqual({
      name: 'SERFC',
      x: [0.5, 0.6, 0.8],
      y: [1 / 3, 2 / 3, 1],
      text: ['usgs-1 · [6h, 12h)', 'usgs-2 · [0h, 6h)', 'usgs-1 · [0h, 6h)'],
    });
  });

  it('leaves tables and text alone', () => {
    expect(unpinned(rows, panel({ type: 'table' }), {})).toEqual([]);
    expect(unpinned(rows, panel({ type: 'text' }), {})).toEqual([]);
  });
});
