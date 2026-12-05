import { describe, expect, it } from 'vitest';

import {
  alpha,
  barFigure,
  cdfFigure,
  defined,
  GL_POINTS,
  lineFigure,
  withGaps,
  type Theme,
} from '../figures';

const theme: Theme = {
  series: ['#2a78d6', '#eb6834', '#1baf7a'],
  fg: '#17212b',
  muted: '#5b6b7b',
  inkMuted: '#898781',
  grid: '#e1e0d9',
  axis: '#c3c2b7',
  bg: '#ffffff',
  line: '#e2e8ee',
  font: 'sans-serif',
};

describe('withGaps', () => {
  it("joins a series' own points and breaks where it skips more than three steps", () => {
    const at = [0, 1, 2, 3, 4, 20, 21];
    const { x, y } = withGaps(at, [1, null, 2, 3, null, 4, 5]);
    expect(y).toEqual([1, 2, 3, null, 4, 5]);
    expect(x).toEqual([0, 2, 3, 11.5, 20, 21]);
  });
});

describe('lineFigure', () => {
  it('draws one line per series, an interval band under it, and a legend for two', () => {
    const fig = lineFigure(theme, {
      x: ['[0h, 6h)', '[6h, 12h)'],
      xLabel: 'Lead time',
      yLabel: 'RMSE',
      series: [
        { name: 'a', values: [1, 2], lo: [0.5, 1.5], hi: [1.5, 2.5] },
        { name: 'b', values: [3, null] },
      ],
    });
    expect(fig.data.map((d) => (d as { name?: string }).name ?? 'band')).toEqual([
      'band',
      'band',
      'a',
      'b',
    ]);
    expect((fig.data[1] as { fill?: string }).fill).toBe('tonexty');
    expect(fig.layout.showlegend).toBe(true);
    expect((fig.layout.xaxis as { categoryarray?: string[] }).categoryarray).toEqual([
      '[0h, 6h)',
      '[6h, 12h)',
    ]);
    expect((fig.layout.xaxis as { ticktext?: string[] }).ticktext).toEqual(['0h', '6h']);
  });

  it("uses WebGL for long series over time, and shares a group's colour and legend entry", () => {
    const n = GL_POINTS + 1;
    const positions = Array.from({ length: n }, (_, i) => i * 3_600_000);
    const values = positions.map((_, i) => i);
    const fig = lineFigure(theme, {
      x: positions.map(String),
      positions,
      xLabel: 'Value time',
      yLabel: 'flow',
      series: [
        { name: 'old', group: 'g', shade: 0.5, values },
        { name: 'new', group: 'g', shade: 1, values },
      ],
    });
    const [older, newer] = fig.data as {
      type: string;
      showlegend: boolean;
      line: { color: string };
    }[];
    expect(older.type).toBe('scattergl');
    expect([older.showlegend, newer.showlegend]).toEqual([true, false]);
    expect(older.line.color).toBe(newer.line.color);
    expect(fig.layout.showlegend).toBe(false); // one group
    expect((fig.layout.xaxis as { type: string }).type).toBe('date');
  });
});

describe('barFigure', () => {
  it('draws horizontal grouped bars, first category on top, labelled when few', () => {
    const fig = barFigure(theme, {
      categories: ['x', 'y'],
      yLabel: 'KGE',
      series: [{ name: 'a', values: [0.5, 0.25] }],
      decimals: 2,
    });
    const bar = fig.data[0] as { orientation: string; text: string[] };
    expect(bar.orientation).toBe('h');
    expect(bar.text).toEqual(['0.50', '0.25']);
    expect((fig.layout.yaxis as { autorange: string }).autorange).toBe('reversed');
  });
});

describe('alpha', () => {
  it('makes a hex colour translucent', () => {
    expect(alpha('#2a78d6', 0.5)).toBe('rgba(42,120,214,0.5)');
    expect(alpha('var(--x)', 0.5)).toBe('var(--x)');
  });
});

describe('defined', () => {
  it('leaves out keys set to undefined', () => {
    expect(Object.keys(defined({ type: 'scatter', marker: undefined }))).toEqual(['type']);
  });
});

describe('cdfFigure', () => {
  const curves = [
    { name: 'nwm', x: [-500, 0.1, 0.5, 0.9], y: [0.25, 0.5, 0.75, 1], text: ['a', 'b', 'c', 'd'] },
  ];

  it('limits the value axis to the range and says how many values are off it', () => {
    const f = cdfFigure(theme, {
      curves,
      xLabel: 'KGE',
      of: 'gages',
      range: { lo: 0.1, hi: 0.9, below: 1, above: 0, note: 'within -1 to 1' },
    });
    expect(f.layout.xaxis?.title).toMatchObject({
      text: 'KGE (within -1 to 1; 1 below off the axis)',
    });
    const [lo, hi] = (f.layout.xaxis?.range ?? []) as number[];
    expect(lo).toBeCloseTo(0.1 - 0.024);
    expect(hi).toBeCloseTo(0.9 + 0.024);
    expect((f.data[0] as { x: number[] }).x).toHaveLength(4); // every value still counts
  });

  it('shows every value when none is off the axis', () => {
    const f = cdfFigure(theme, {
      curves,
      xLabel: 'KGE',
      of: 'gages',
      range: { lo: -500, hi: 0.9, below: 0, above: 0, note: 'full range' },
    });
    expect(f.layout.xaxis?.range).toBeUndefined();
    expect(f.layout.xaxis?.title).toMatchObject({ text: 'KGE' });
  });
});
