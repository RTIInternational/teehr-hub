/**
 * Plotly figures for the app's charts, from series and the page's theme (pure: no DOM).
 *
 * Ordered x (lead-time bins, times, numbers) draws lines, one per series, with interval
 * bands; categories draw grouped horizontal bars. Colors follow the series in a fixed
 * slot order (validated for colour-vision deficiency on both themes); a legend for two
 * or more series; a unified hover listing every series' value.
 */
import type { Config, Data, Layout } from 'plotly.js';

import type { AxisRange } from './colorScale';

export interface Series {
  name: string;
  /** One value per x position (null: no value there). */
  values: (number | null)[];
  lo?: (number | null)[];
  hi?: (number | null)[];
  /** Lines of one group (e.g. a series' forecast issues) share its colour and legend entry. */
  group?: string;
  /** How recent within its group, 0 to 1 (1: newest, drawn darkest and on top). */
  shade?: number;
}

/** The page's chart colours and font, read from its CSS tokens (see styles.css). */
export interface Theme {
  series: string[];
  fg: string;
  muted: string;
  inkMuted: string;
  grid: string;
  axis: string;
  bg: string;
  line: string;
  font: string;
}

export interface Figure {
  data: Data[];
  layout: Partial<Layout>;
}

/** Points per line past which WebGL draws it (SVG slows down with many points). */
export const GL_POINTS = 5_000;

export const CONFIG: Partial<Config> = {
  displaylogo: false,
  responsive: true,
  displayModeBar: 'hover',
  modeBarButtonsToRemove: ['select2d', 'lasso2d', 'autoScale2d'],
  toImageButtonOptions: { format: 'png', scale: 2 },
};

/** ``trace`` without keys set to ``undefined`` (Plotly reads them as given, and fails). */
export function defined(trace: Record<string, unknown>): Data {
  return Object.fromEntries(Object.entries(trace).filter(([, v]) => v !== undefined)) as Data;
}

/** Series colour for slot ``i``. */
export const colour = (theme: Theme, i: number) => theme.series[i % theme.series.length];

/** ``#rrggbb`` at ``alpha`` as ``rgba(...)`` (other colour forms are returned unchanged). */
export function alpha(color: string, a: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color.trim());
  if (!m) return color;
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16));
  return `rgba(${r},${g},${b},${a})`;
}

function axis(theme: Theme, title: string) {
  return {
    title: { text: title, font: { size: 12, color: theme.muted } },
    gridcolor: theme.grid,
    linecolor: theme.axis,
    zerolinecolor: theme.axis,
    tickfont: { size: 11, color: theme.inkMuted },
    automargin: true,
  };
}

function base(theme: Theme, height: number, legend: boolean): Partial<Layout> {
  return {
    height,
    autosize: true,
    margin: { l: 56, r: 16, t: legend ? 36 : 12, b: 44 },
    // The page's own background: Plotly outlines hover lines against it.
    paper_bgcolor: theme.bg,
    plot_bgcolor: theme.bg,
    modebar: { bgcolor: 'rgba(0,0,0,0)', color: theme.inkMuted, activecolor: theme.fg },
    font: { family: theme.font, color: theme.fg, size: 12 },
    showlegend: legend,
    legend: {
      orientation: 'h',
      x: 0,
      y: 1.02,
      yanchor: 'bottom',
      font: { size: 12, color: theme.fg },
    },
    hoverlabel: { bgcolor: theme.bg, bordercolor: theme.line, font: { color: theme.fg, size: 12 } },
  };
}

/**
 * A series' own points, with a break (null) where it skips more than three of its usual
 * steps: a gap in the data. Others' times (nulls in ``values``) don't break it.
 */
export function withGaps(
  at: number[],
  values: (number | null)[]
): { x: number[]; y: (number | null)[] } {
  const idx = values
    .map((v, i) => (v !== null && Number.isFinite(v) ? i : -1))
    .filter((i) => i >= 0);
  const steps = idx
    .slice(1)
    .map((i, k) => at[i] - at[idx[k]])
    .sort((a, b) => a - b);
  const usual = steps[Math.floor(steps.length / 2)] ?? 0;
  const x: number[] = [];
  const y: (number | null)[] = [];
  idx.forEach((i, k) => {
    if (k > 0 && at[i] - at[idx[k - 1]] > 3 * usual) {
      x.push((at[i] + at[idx[k - 1]]) / 2);
      y.push(null);
    }
    x.push(at[i]);
    y.push(values[i]);
  });
  return { x, y };
}

export interface LineOptions {
  x: string[];
  xLabel: string;
  /** Where each x sits in epoch ms (a time axis); categories in order without. */
  positions?: number[];
  series: Series[];
  yLabel: string;
  decimals?: number;
  height?: number;
}

/** Lines over an ordered x, with interval bands. */
export function lineFigure(theme: Theme, o: LineOptions): Figure {
  const { x, xLabel, positions, series, yLabel, decimals = 3, height = 320 } = o;
  const groups = series.some((s) => s.group)
    ? [...new Set(series.map((s) => s.group ?? s.name))]
    : null;
  const slot = (i: number) => (groups ? groups.indexOf(series[i].group ?? series[i].name) : i);
  const time = positions !== undefined;
  const fmt = `%{y:,.${decimals}f}`;
  const data: Data[] = [];
  const legendShown = new Set<string>();
  series.forEach((s, i) => {
    const color = colour(theme, slot(i));
    const key = s.group ?? s.name;
    const pts = time ? withGaps(positions, s.values) : { x, y: s.values };
    const gl = pts.x.length > GL_POINTS;
    const type = gl ? 'scattergl' : 'scatter';
    if (s.lo && s.hi) {
      const bx = time ? positions : x;
      data.push(
        {
          type,
          x: bx,
          y: s.hi,
          mode: 'lines',
          line: { width: 0, color },
          hoverinfo: 'skip',
          showlegend: false,
          legendgroup: key,
        },
        {
          type,
          x: bx,
          y: s.lo,
          mode: 'lines',
          line: { width: 0, color },
          fill: 'tonexty',
          fillcolor: alpha(color, 0.14),
          hoverinfo: 'skip',
          showlegend: false,
          legendgroup: key,
        }
      );
    }
    const shade = s.shade ?? 1;
    const markers = !groups && x.length <= 40;
    const interval =
      s.lo && s.hi ? s.values.map((_, j) => [s.lo?.[j] ?? null, s.hi?.[j] ?? null]) : undefined;
    data.push(
      defined({
        type,
        x: pts.x,
        y: pts.y,
        name: key,
        legendgroup: key,
        showlegend: !legendShown.has(key),
        mode: markers ? 'lines+markers' : 'lines',
        line: { color, width: shade < 1 ? 1.25 : 2 },
        marker: markers ? { size: 8, color, line: { color: theme.bg, width: 2 } } : undefined,
        opacity: 0.2 + 0.8 * shade,
        connectgaps: false,
        customdata: interval,
        hovertemplate: interval
          ? `${fmt} [%{customdata[0]:,.${decimals}f}, %{customdata[1]:,.${decimals}f}]<extra>${key}</extra>`
          : `${fmt}<extra>${key}</extra>`,
      })
    );
    legendShown.add(key);
  });
  const legend = legendShown.size >= 2;
  const layout: Partial<Layout> = {
    ...base(theme, height, legend),
    hovermode: 'x unified',
    xaxis: {
      ...axis(theme, xLabel),
      type: time ? 'date' : 'category',
      ...(time
        ? { hoverformat: '%Y-%m-%d %H:%M UTC' }
        : { categoryorder: 'array', categoryarray: x, ...binTicks(x) }),
      showspikes: true,
      spikemode: 'across',
      spikecolor: theme.axis,
      spikethickness: 1,
      spikedash: 'solid',
    },
    yaxis: { ...axis(theme, yLabel), separatethousands: true },
  };
  return { data, layout };
}

/** Lead-time bins (``[6h, 12h)``) are labelled by where they start (``6h``); hover has the bin. */
function binTicks(x: string[]): { tickvals?: string[]; ticktext?: string[] } {
  if (!x.length || !x.every((v) => /^[[(][^,]+, [^,]+[)\]]$/.test(v))) return {};
  return { tickvals: x, ticktext: x.map((v) => v.slice(1, v.indexOf(','))) };
}

export interface BarOptions {
  categories: string[];
  series: Series[];
  yLabel: string;
  decimals?: number;
  /** Fixed height (a dashboard panel); by default it grows with the categories. */
  height?: number;
}

/** Grouped horizontal bars: one row per category, one bar per series. */
export function barFigure(theme: Theme, o: BarOptions): Figure {
  const { categories, series, yLabel, decimals = 3, height } = o;
  const single = categories.length === 1 && !categories[0];
  // Few bars carry their value as a label; many leave it to the hover.
  const labels = categories.length * series.length <= 8;
  const data: Data[] = series.map((s, i) => {
    const interval =
      s.lo && s.hi ? s.values.map((_, j) => [s.lo?.[j] ?? null, s.hi?.[j] ?? null]) : undefined;
    return defined({
      type: 'bar',
      orientation: 'h',
      name: s.name,
      y: single ? [s.name] : categories,
      x: s.values,
      marker: { color: colour(theme, i) },
      text: labels ? s.values.map((v) => (v === null ? '' : v.toFixed(decimals))) : undefined,
      textposition: 'outside',
      textfont: { color: theme.muted, size: 11 },
      cliponaxis: false,
      customdata: interval,
      hovertemplate: interval
        ? `%{x:,.${decimals}f} [%{customdata[0]:,.${decimals}f}, %{customdata[1]:,.${decimals}f}]<extra>${s.name}</extra>`
        : `%{x:,.${decimals}f}<extra>${s.name}</extra>`,
    });
  });
  const rows = single ? series.length : categories.length;
  const rowH = single ? 26 : series.length * 16 + 14;
  const legend = series.length >= 2 && !single;
  return {
    data,
    layout: {
      ...base(theme, height ?? Math.max(140, rows * rowH + 90), legend),
      barmode: 'group',
      bargap: 0.25,
      bargroupgap: 0.08,
      barcornerradius: 4,
      hovermode: 'closest',
      xaxis: { ...axis(theme, yLabel), separatethousands: true, zeroline: true },
      yaxis: {
        ...axis(theme, ''),
        autorange: 'reversed',
        type: 'category',
        tickfont: { size: 12, color: theme.fg },
      },
    } as Partial<Layout>,
  };
}

export interface ScatterOptions {
  /** One group of points per series: x and y, and a label for each point's hover. */
  groups: { name: string; x: number[]; y: number[]; text: string[] }[];
  xLabel: string;
  yLabel: string;
  decimals?: number;
  height?: number;
}

/** Points of one metric (or attribute) against another, coloured by series. */
export function scatterFigure(theme: Theme, o: ScatterOptions): Figure {
  const { groups, xLabel, yLabel, decimals = 3, height = 320 } = o;
  const data: Data[] = groups.map((g, i) =>
    defined({
      type: g.x.length > GL_POINTS ? 'scattergl' : 'scatter',
      mode: 'markers',
      name: g.name,
      x: g.x,
      y: g.y,
      text: g.text,
      marker: {
        size: 8,
        color: alpha(colour(theme, i), 0.75),
        line: { color: theme.bg, width: 1 },
      },
      hovertemplate: `%{text}<br>${xLabel}: %{x:,.${decimals}f}<br>${yLabel}: %{y:,.${decimals}f}<extra>${g.name}</extra>`,
    })
  );
  return {
    data,
    layout: {
      ...base(theme, height, groups.length >= 2),
      hovermode: 'closest',
      xaxis: { ...axis(theme, xLabel), separatethousands: true },
      yaxis: { ...axis(theme, yLabel), separatethousands: true },
    },
  };
}

export interface CdfOptions {
  /** One curve per series: values ascending, the share at or below each, and what each is. */
  curves: { name: string; x: number[]; y: number[]; text: string[] }[];
  xLabel: string;
  /** What one value is, for the hover ("gages"). */
  of: string;
  decimals?: number;
  height?: number;
  /** The value axis's range (from ``axisRange``); without, all of the values. */
  range?: AxisRange;
}

/**
 * Empirical cumulative distributions, one step line per series: how many of the values
 * are at or below each. ``range`` limits the value axis (outliers or invalid values would
 * squash the rest); each curve's shares still count every value, and the axis title says
 * how many are off it (double-click shows all of them).
 */
export function cdfFigure(theme: Theme, o: CdfOptions): Figure {
  const { curves, xLabel, of, decimals = 3, height = 320, range } = o;
  const data: Data[] = curves.map((c, i) =>
    defined({
      type: c.x.length > GL_POINTS ? 'scattergl' : 'scatter',
      mode: 'lines',
      line: { shape: 'hv', width: 2, color: colour(theme, i) },
      name: `${c.name} (${c.x.length.toLocaleString('en-US')})`,
      x: c.x,
      y: c.y,
      text: c.text,
      hovertemplate: `%{text}<br>${xLabel}: %{x:,.${decimals}f}<br>%{y:.0%} of ${of} at or below<extra>${c.name}</extra>`,
    })
  );
  const off = range
    ? [
        range.below && `${range.below.toLocaleString('en-US')} below`,
        range.above && `${range.above.toLocaleString('en-US')} above`,
      ].filter(Boolean)
    : [];
  const title = off.length ? `${xLabel} (${range?.note}; ${off.join(', ')} off the axis)` : xLabel;
  const pad = range ? (range.hi - range.lo) * 0.03 : 0;
  return {
    data,
    layout: {
      ...base(theme, height, curves.length >= 2),
      hovermode: 'closest',
      xaxis: {
        ...axis(theme, title),
        separatethousands: true,
        ...(range && off.length ? { range: [range.lo - pad, range.hi + pad] } : {}),
      },
      yaxis: { ...axis(theme, `Share of ${of} at or below`), range: [0, 1.02], tickformat: '.0%' },
    },
  };
}
