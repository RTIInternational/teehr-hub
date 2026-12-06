/**
 * Dashboards (see docs/design/dashboards.md): the spec's shape, variables, and turning a
 * panel's rows into what it draws. Pure, so it's tested without a browser.
 */
import type { Row } from '@/shared/v1';

import type { Series } from './figures';
import { cellText, label, utc } from './format';
import { determinedBy, intervalColumns, metricColumns, order, ordered } from './results';

/** A range a column's numbers must fall in (inclusive); a bound may be a variable (``$min``). */
export interface Bounds {
  min?: number | string | null;
  max?: number | string | null;
}
/** Filters on result columns: one value, any of several (a multi-select), or a range. */
export type Where = Record<string, string | string[] | Bounds>;

export const isBounds = (v: unknown): v is Bounds =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export interface VariableSpec {
  label?: string;
  from?: { evaluation: string; column: string; where?: Where };
  options?: string[];
  default?: string | string[];
  multi?: boolean;
}

export interface ValuesSpec {
  primary?: string;
  secondary?: string | string[];
  relation?: string;
  on_attribute?: string;
  series: string;
  period?: string;
  start?: string;
  end?: string;
  issues?: number;
}

export type Source = { evaluation: string; run?: string } | { values: ValuesSpec };

export type PanelType = 'line' | 'bar' | 'scatter' | 'cdf' | 'map' | 'table' | 'stat' | 'text';

export interface PanelSpec {
  id: string;
  type: PanelType;
  title?: string;
  source?: Source;
  where?: Where;
  x?: string;
  y?: string | string[];
  series?: string;
  color?: string;
  /** map: the variable (``$gage``) that clicking a place sets. */
  select?: string;
  /** cdf: the grouping columns each curve pools (default: the gage). */
  over?: string[];
  interval?: boolean;
  /** cdf or map: from/to boxes on the metric while viewing (default: not shown). */
  range_boxes?: boolean;
  /** cdf or map: a slider for the same range, by percentile (default: not shown). */
  range_slider?: boolean;
  value?: { column: string; reduce?: Reduce; over?: string[] };
  columns?: string[];
  sort?: Record<string, 'asc' | 'desc'>;
  limit?: number;
  text?: string;
  unit?: string;
  layout: { x: number; y: number; w: number; h: number };
}

export interface DashboardSpec {
  version?: 1;
  title: string;
  description?: string;
  unit?: string;
  variables?: Record<string, VariableSpec>;
  panels?: PanelSpec[];
}

/** The run each evaluation's panels show (from the API, with the spec). */
export interface SourceRun {
  evaluation: string;
  evaluation_version: number;
  run_id: string | null;
  run_version: number | null;
  finished_at: string | null;
}

export interface Frozen {
  at: string;
  by?: string | null;
  bundle: string;
}

export interface Share {
  token: string;
  created_at: string;
  created_by: string | null;
  /** The frozen bundle the link shows. */
  bundle: string;
}

export interface Dashboard {
  name: string;
  title: string;
  version: number;
  spec_hash: string;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  spec?: DashboardSpec;
  sources?: SourceRun[];
  frozen?: Frozen | null;
  share?: Share | null;
}

/** One evaluation's results in a frozen dashboard's bundle. */
export interface BundleResults {
  evaluation: string;
  run: string;
  run_version: number;
  finished_at: string | null;
  unit: string | null;
  result_unit: string | null;
  file: string;
  rows: number;
  places: { column: string; property: string; tiles: string } | null;
}

/** What a frozen dashboard's bundle holds, and where. */
export interface Manifest {
  version: 1;
  bundle: string;
  frozen_at: string;
  frozen_by: string | null;
  results: BundleResults[];
  /** Panel ID -> series key -> its lines' file. */
  values: Record<string, Record<string, { file: string; thinned: boolean }>>;
  /** Map tiles: a public layer (by name) or a copy in the bundle (``file``). */
  tiles: Record<string, { layer: string; lake?: string; file?: string }>;
}

/** Each variable's chosen values (one for a single choice). */
export type Choices = Record<string, string[]>;

const VARIABLE = /\$([A-Za-z_][A-Za-z0-9_]*)/g;

/** ``text`` with each ``$name`` replaced by its choice (several joined with commas); a
 * variable with no choice yet (its options still loading) stays ``$name``. */
export function fill(text: string, choices: Choices): string {
  return text.replace(VARIABLE, (whole, name: string) =>
    choices[name]?.length ? choices[name].join(', ') : whole
  );
}

/** A filter value: ``$name`` alone stands for every chosen value (a multi-select). */
function values(value: string | string[], choices: Choices): string[] {
  const list = Array.isArray(value) ? value : [value];
  return list.flatMap((v) => {
    const m = /^\$([A-Za-z_][A-Za-z0-9_]*)$/.exec(v);
    return m && choices[m[1]] ? choices[m[1]] : [fill(v, choices)];
  });
}

/** A resolved range: the numbers a column's values must fall between (inclusive). */
export interface Range {
  min?: number;
  max?: number;
}
/** A resolved filter: the values a column may take, or the range its numbers must be in. */
export type Allowed = string[] | Range;

/** A bound with variables filled in (one that doesn't resolve to a number is ignored). */
function bound(v: number | string | null | undefined, choices: Choices): number | undefined {
  if (v === undefined || v === null) return undefined;
  const text = typeof v === 'number' ? String(v) : fill(v, choices).trim();
  const n = text === '' ? NaN : Number(text);
  return Number.isFinite(n) ? n : undefined;
}

/** Filters with variables filled in: each column and the values (or range) it may take. */
export function resolveWhere(where: Where | undefined, choices: Choices): Record<string, Allowed> {
  return Object.fromEntries(
    Object.entries(where ?? {}).map(([c, v]): [string, Allowed] => [
      fill(c, choices),
      isBounds(v) ? { min: bound(v.min, choices), max: bound(v.max, choices) } : values(v, choices),
    ])
  );
}

/** Whether ``v`` is a number within ``range`` (a value that isn't a number never is). */
export function inRange(v: unknown, range: Range): boolean {
  return (
    typeof v === 'number' &&
    Number.isFinite(v) &&
    (range.min === undefined || v >= range.min) &&
    (range.max === undefined || v <= range.max)
  );
}

/** Whether a range limits anything. */
export const limits = (range: Range) => range.min !== undefined || range.max !== undefined;

/** Rows matching every filter: a column's value among its allowed values, or in its range. */
export function filterRows(rows: Row[], where: Record<string, Allowed>): Row[] {
  const entries = Object.entries(where).filter(([, a]) => Array.isArray(a) || limits(a));
  return rows.filter((r) =>
    entries.every(([c, a]) => (Array.isArray(a) ? a.includes(cellText(r[c])) : inRange(r[c], a)))
  );
}

/** Just the value filters, or just the ranges, of resolved filters. */
export function splitWhere(where: Record<string, Allowed>): {
  equal: Record<string, string[]>;
  ranges: Record<string, Range>;
} {
  const equal: Record<string, string[]> = {};
  const ranges: Record<string, Range> = {};
  for (const [c, a] of Object.entries(where)) {
    if (Array.isArray(a)) equal[c] = a;
    else if (limits(a)) ranges[c] = a;
  }
  return { equal, ranges };
}

/** A range in words: "from −10", "to 1", "from −10 to 1". */
export function describeRange(range: Range, fmt: (v: number) => string = String): string {
  return [
    range.min !== undefined && `from ${fmt(range.min)}`,
    range.max !== undefined && `to ${fmt(range.max)}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** A variable's options: its list, or a column's distinct values in (filtered) rows. */
export function optionsOf(spec: VariableSpec, rows: Row[] | undefined, choices: Choices): string[] {
  if (spec.options) return spec.options;
  if (!spec.from || !rows) return [];
  const kept = filterRows(rows, resolveWhere(spec.from.where, choices));
  const found = [...new Set(kept.map((r) => cellText(r[spec.from!.column])))].filter(Boolean);
  return ordered(found) ? order(found) : found.sort();
}

/**
 * Each variable's choice, in order (later options cascade from earlier choices): what the
 * viewer picked (``picked``, e.g. from the URL) when it's still an option, else the
 * default, else the first option.
 */
export function choose(
  variables: Record<string, VariableSpec>,
  rowsOf: (evaluation: string) => Row[] | undefined,
  picked: Choices
): { choices: Choices; options: Record<string, string[]> } {
  const choices: Choices = {};
  const options: Record<string, string[]> = {};
  for (const [name, spec] of Object.entries(variables)) {
    const opts = optionsOf(spec, spec.from ? rowsOf(spec.from.evaluation) : undefined, choices);
    options[name] = opts;
    const valid = (vs: string[] | undefined) => (vs ?? []).filter((v) => opts.includes(v));
    const fallback =
      spec.default === undefined ? [] : Array.isArray(spec.default) ? spec.default : [spec.default];
    let chosen = valid(picked[name]);
    if (!chosen.length) chosen = valid(fallback);
    if (!chosen.length && opts.length) chosen = [opts[0]];
    choices[name] = spec.multi ? chosen : chosen.slice(0, 1);
  }
  return { choices, options };
}

/** Grouping columns of results: every value a string (or null). */
export function groupColumns(rows: Row[]): string[] {
  if (rows.length === 0) return [];
  return Object.keys(rows[0]).filter(
    (c) =>
      c !== 'null_reason' &&
      c !== 'geometry' &&
      rows.every((r) => r[c] === null || typeof r[c] === 'string')
  );
}

/** Metrics shown first, when results have them. */
export const PREFERRED = [
  'kling_gupta_efficiency',
  'nash_sutcliffe_efficiency',
  'root_mean_square_error',
  'mean_absolute_percentage_error',
  'mean_crps_ensemble',
  'mean_absolute_error',
];

/** The metric to show when a panel doesn't say. */
export function defaultMetric(rows: Row[], groupBy: string[]): string | undefined {
  const numeric = metricColumns(rows, groupBy);
  return (
    PREFERRED.find((m) => numeric.includes(m)) ?? numeric.find((m) => m !== 'count') ?? numeric[0]
  );
}

export interface Plotted {
  x: string[];
  /** Epoch ms of each x when the x column holds times. */
  positions?: number[];
  series: Series[];
  xLabel: string;
  yLabel: string;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * A line or bar panel's series from result rows: ``x`` across, ``y`` (one metric, or
 * several as separate series), one series per value of ``series``, with bootstrap
 * intervals when asked and present.
 */
/** A line or bar panel's metrics, the column across (``xKey``) and the one whose values are lines. */
export function axes(
  rows: Row[],
  panel: PanelSpec,
  choices: Choices
): { ys: string[]; xKey: string; seriesKey?: string } {
  const groupBy = groupColumns(rows);
  const ys = (Array.isArray(panel.y) ? panel.y : panel.y ? [panel.y] : []).map((y) =>
    fill(y, choices)
  );
  if (!ys.length) {
    const metric = defaultMetric(rows, groupBy);
    if (metric) ys.push(metric);
  }
  const seriesKey = panel.series
    ? fill(panel.series, choices)
    : groupBy.includes('secondary_dataset') && panel.x !== 'secondary_dataset'
      ? 'secondary_dataset'
      : undefined;
  const others = groupBy.filter((g) => g !== seriesKey);
  const xKey = panel.x
    ? fill(panel.x, choices)
    : (others.find((g) => ordered(rows.map((r) => cellText(r[g])))) ?? others[0] ?? '');
  return { ys, xKey, seriesKey };
}

/** The columns a number or a CDF's curve pools: its ``over``, or the gage (``primary_series_key``) when there is one. */
export function pooled(panel: PanelSpec, rows: Row[], choices: Choices): string[] {
  const over = panel.type === 'cdf' ? panel.over : panel.value?.over;
  if (over) return over.map((c) => fill(c, choices));
  return groupColumns(rows).includes('primary_series_key') ? ['primary_series_key'] : [];
}

/**
 * The columns that tell a panel's marks apart: a line or bar's x and series, a map's
 * places (``place``), and for a number, the columns it pools. ``null``: every row is a
 * mark (tables, scatters, text). A CDF's curve is its series value, pooled over ``over``.
 */
export function markKey(
  rows: Row[],
  panel: PanelSpec,
  choices: Choices,
  place?: string | null
): string[] | null {
  switch (panel.type) {
    case 'line':
    case 'bar': {
      const { xKey, seriesKey } = axes(rows, panel, choices);
      return [xKey, ...(seriesKey ? [seriesKey] : [])].filter(Boolean);
    }
    case 'map':
      return place ? [place] : null;
    case 'stat':
      return pooled(panel, rows, choices);
    case 'cdf': {
      const by = cdfSeries(rows, panel, choices);
      return [...(by ? [by] : []), ...pooled(panel, rows, choices)];
    }
    default:
      return null;
  }
}

/** A CDF panel's column whose values are curves: its ``series``, or the forecast. */
export function cdfSeries(rows: Row[], panel: PanelSpec, choices: Choices): string | null {
  if (panel.series) return fill(panel.series, choices);
  return groupColumns(rows).includes('secondary_dataset') ? 'secondary_dataset' : null;
}

export interface Curve {
  name: string;
  /** The values in ascending order, and the share of them at or below each (0 to 1]. */
  x: number[];
  y: number[];
  /** What each value is (its pooled columns' values, e.g. its gage). */
  text: string[];
}

/** A CDF panel's metric: its ``x``, or the results' default metric. */
export function cdfColumn(rows: Row[], panel: PanelSpec, choices: Choices): string {
  return panel.x ? fill(panel.x, choices) : (defaultMetric(rows, groupColumns(rows)) ?? '');
}

/** A CDF panel's curves: one per series, each over the column ``x``'s finite values. */
export function cdfCurves(
  rows: Row[],
  panel: PanelSpec,
  choices: Choices
): { column: string; curves: Curve[] } {
  const column = cdfColumn(rows, panel, choices);
  const by = cdfSeries(rows, panel, choices);
  const over = pooled(panel, rows, choices);
  const names = by ? [...new Set(rows.map((r) => cellText(r[by])))].sort() : [''];
  const curves = names.map((name) => {
    const mine = rows
      .filter((r) => (by ? cellText(r[by]) === name : true))
      .filter((r) => typeof r[column] === 'number' && Number.isFinite(r[column]))
      .sort((a, b) => (a[column] as number) - (b[column] as number));
    const n = mine.length;
    return {
      name: name || label(column),
      x: mine.map((r) => r[column] as number),
      y: mine.map((_, i) => (i + 1) / n),
      text: mine.map((r) => over.map((c) => cellText(r[c])).join(' · ')),
    };
  });
  return { column, curves: curves.filter((c) => c.x.length > 0) };
}

/**
 * The grouping columns a panel still has to choose one value of: those that vary within
 * one of its marks (several rows would be one point, bar or place) and that its ``where``
 * doesn't name. The panel offers a choice of each, rather than mixing them.
 */
export function unpinned(
  rows: Row[],
  panel: PanelSpec,
  choices: Choices,
  place?: string | null
): string[] {
  const key = markKey(rows, panel, choices, place);
  if (key === null || rows.length === 0) return [];
  const named = new Set(
    Object.entries(panel.where ?? {})
      .filter(([, v]) => !isBounds(v)) // a range doesn't choose one value
      .map(([c]) => fill(c, choices))
  );
  const varies = (g: string) => new Set(rows.map((r) => cellText(r[g]))).size > 1;
  return groupColumns(rows).filter(
    (g) =>
      !key.includes(g) &&
      !named.has(g) &&
      (panel.type === 'stat' || key.length === 0 ? varies(g) : !determinedBy(rows, key, g))
  );
}

export function plotRows(rows: Row[], panel: PanelSpec, choices: Choices): Plotted {
  const { ys, xKey, seriesKey } = axes(rows, panel, choices);
  const raw = [...new Set(rows.map((r) => cellText(r[xKey])))];
  const x = ordered(raw) ? order(raw) : panel.type === 'bar' ? raw.sort() : raw;
  const times = x.length > 0 && x.every((v) => /^\d{4}-\d{2}-\d{2}/.test(v));
  const columns = rows.length ? Object.keys(rows[0]) : [];
  const names = seriesKey ? [...new Set(rows.map((r) => cellText(r[seriesKey])))].sort() : [''];
  const series: Series[] = [];
  for (const y of ys) {
    const band = panel.interval === false ? null : intervalColumns(columns, y);
    for (const name of names) {
      const mine = seriesKey ? rows.filter((r) => cellText(r[seriesKey]) === name) : rows;
      const at = new Map(mine.map((r) => [cellText(r[xKey]), r]));
      const get = (c: string) => x.map((v) => num(at.get(v)?.[c]));
      const parts = [ys.length > 1 ? label(y) : '', name].filter(Boolean);
      series.push({
        name: parts.join(' · ') || label(y),
        values: get(y),
        lo: band ? get(band[0]) : undefined,
        hi: band ? get(band[1]) : undefined,
      });
    }
  }
  return {
    x,
    positions: times ? x.map((v) => Date.parse(v)) : undefined,
    series,
    xLabel: label(xKey),
    yLabel: ys.map(label).join(', '),
  };
}

export type Reduce = 'median' | 'mean' | 'min' | 'max' | 'sum' | 'count' | 'first';

/** One number from a column's values. */
export function reduce(values: unknown[], how: Reduce = 'median'): number | null {
  if (how === 'count') return values.filter((v) => v !== null && v !== undefined).length;
  const v = values.map(num).filter((n): n is number => n !== null);
  if (!v.length) return null;
  switch (how) {
    case 'first':
      return v[0];
    case 'sum':
      return v.reduce((a, b) => a + b, 0);
    case 'mean':
      return v.reduce((a, b) => a + b, 0) / v.length;
    case 'min':
      return Math.min(...v);
    case 'max':
      return Math.max(...v);
    default: {
      const s = [...v].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
  }
}

/** Rows sorted by the panel's ``sort`` (nulls last) and cut to its ``limit``. */
export function sortRows(
  rows: Row[],
  sort: Record<string, 'asc' | 'desc'> | undefined,
  limit?: number
): Row[] {
  const keys = Object.entries(sort ?? {});
  const out = [...rows];
  if (keys.length) {
    out.sort((a, b) => {
      for (const [c, dir] of keys) {
        const [x, y] = [a[c], b[c]];
        if (x === y) continue;
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        const cmp =
          typeof x === 'number' && typeof y === 'number'
            ? x - y
            : cellText(x).localeCompare(cellText(y));
        if (cmp) return dir === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }
  return limit ? out.slice(0, limit) : out;
}

/** An ISO 8601 duration like ``P30D``, ``PT6H`` or ``PT15M`` in milliseconds (null if not one). */
export function durationMs(text: string): number | null {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text);
  if (!m || text === 'P' || text.endsWith('T')) return null;
  const [w, d, h, min, s] = m.slice(1).map((g) => Number(g ?? 0));
  return ((((w * 7 + d) * 24 + h) * 60 + min) * 60 + s) * 1000;
}

/** A dataset reference: ``public.<name>`` is the public lake's, a bare name the project's. */
export function datasetPath(ref: string, project: string): string {
  const [lake, name] = ref.startsWith('public.') ? ['public', ref.slice(7)] : [project, ref];
  return `/v1/projects/${lake}/datasets/${name}`;
}

// -- hydrographs ----------------------------------------------------------------------------

export interface Lines {
  x: string[];
  positions: number[];
  series: Series[];
  yLabel: string;
}

const short = (ref: string) => ref.replace(/^public\./, '');

/**
 * A hydrograph's lines from its rows (``dataset``, ``series_key``, ``reference_time``,
 * ``member``, ``value_time``, ``value``, ``unit``): one per dataset and series, and per
 * forecast issue (older issues lighter), in the order the panel lists its datasets.
 */
export function linesOf(rows: Row[], spec: ValuesSpec): Lines {
  const datasets = [
    ...(spec.primary ? [spec.primary] : []),
    ...(Array.isArray(spec.secondary) ? spec.secondary : spec.secondary ? [spec.secondary] : []),
  ];
  const keysOf = new Map<string, Set<string>>();
  for (const r of rows) {
    const d = cellText(r.dataset);
    keysOf.set(d, (keysOf.get(d) ?? new Set()).add(cellText(r.series_key)));
  }
  const byLine = new Map<
    string,
    { dataset: string; name: string; issue: string; points: Map<number, number | null> }
  >();
  for (const r of rows) {
    const d = cellText(r.dataset);
    const id = `${d}|${cellText(r.series_key)}|${cellText(r.reference_time)}|${cellText(r.member)}`;
    let line = byLine.get(id);
    if (!line) {
      const name =
        (keysOf.get(d)?.size ?? 0) > 1 ? `${short(d)} ${cellText(r.series_key)}` : short(d);
      line = { dataset: d, name, issue: cellText(r.reference_time), points: new Map() };
      byLine.set(id, line);
    }
    line.points.set(
      Date.parse(cellText(r.value_time)),
      typeof r.value === 'number' ? r.value : null
    );
  }
  const order = (d: string) => {
    const i = datasets.indexOf(d);
    return i < 0 ? datasets.length : i;
  };
  const lines = [...byLine.values()].sort(
    (a, b) =>
      order(a.dataset) - order(b.dataset) ||
      a.name.localeCompare(b.name) ||
      a.issue.localeCompare(b.issue)
  );
  const positions = [...new Set(lines.flatMap((l) => [...l.points.keys()]))].sort((a, b) => a - b);
  const issuesOf = (name: string) => lines.filter((l) => l.name === name).map((l) => l.issue);
  const series: Series[] = lines.map((l) => {
    const mine = issuesOf(l.name);
    const grouped = mine.length > 1;
    return {
      name: grouped && l.issue ? `${l.name} ${utc(l.issue)}` : l.name,
      group: grouped ? l.name : undefined,
      shade: grouped ? (mine.indexOf(l.issue) + 1) / mine.length : undefined,
      values: positions.map((t) => l.points.get(t) ?? null),
    };
  });
  const unit = rows.find((r) => r.unit)?.unit;
  return {
    x: positions.map((t) => new Date(t).toISOString()),
    positions,
    series,
    yLabel: unit ? `Value (${cellText(unit)})` : 'Value',
  };
}

// -- text panels: a small, safe subset of Markdown ------------------------------------------

export type Inline = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  href?: string;
};
export type Block =
  | { kind: 'h'; level: number; inline: Inline[] }
  | { kind: 'p'; inline: Inline[] }
  | { kind: 'ul'; items: Inline[][] };

/** Inline Markdown: **bold**, *italic*, `code` and [links](https://…). */
export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    if (m[1]) out.push({ text: m[1], bold: true });
    else if (m[2]) out.push({ text: m[2], italic: true });
    else if (m[3]) out.push({ text: m[3], code: true });
    else if (/^https?:\/\//.test(m[5])) out.push({ text: m[4], href: m[5] });
    else out.push({ text: m[4] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Block Markdown: ``#`` headings, ``-`` lists and paragraphs (blank-line separated). */
export function markdown(text: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: 'p', inline: inline(para.join(' ')) });
    if (list.length) blocks.push({ kind: 'ul', items: list.map(inline) });
    para = [];
    list = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const li = /^[-*]\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (h) {
      flush();
      blocks.push({ kind: 'h', level: h[1].length, inline: inline(h[2]) });
    } else if (li) {
      if (para.length) flush();
      list.push(li[1]);
    } else {
      if (list.length) flush();
      para.push(line);
    }
  }
  flush();
  return blocks;
}

/** A starting point for a new dashboard. */
export const STARTER = `title: My dashboard
description: What these panels show.

variables:
  metric:
    label: Metric
    # Results name metrics in full (kge's column is kling_gupta_efficiency).
    options: [kling_gupta_efficiency, nash_sutcliffe_efficiency, root_mean_square_error]

panels:
  - id: notes
    type: text
    text: |
      ## About
      Add panels that show your evaluations' results. Each names a saved
      evaluation as its source; see the dashboard guide for every panel type.
    layout: {x: 0, y: 0, w: 12, h: 2}
`;

// -- editing --------------------------------------------------------------------------------

export type Layout = PanelSpec['layout'];

/** Where a new panel goes: below every other panel, at the left. */
export function placeBelow(panels: PanelSpec[], w = 6, h = 6): Layout {
  const y = Math.max(0, ...panels.map((p) => p.layout.y + p.layout.h));
  return { x: 0, y, w, h };
}

/** A panel ID not yet used: ``<type>``, else ``<type>_2``, ``<type>_3``, … */
export function newPanelId(panels: PanelSpec[], type: string): string {
  const taken = new Set(panels.map((p) => p.id));
  if (!taken.has(type)) return type;
  let n = 2;
  while (taken.has(`${type}_${n}`)) n++;
  return `${type}_${n}`;
}

/** The panels with the grid's positions (``i`` is a panel's ID); panels not in it keep theirs. */
export function withLayout(
  panels: PanelSpec[],
  layout: readonly ({ i: string } & Layout)[]
): PanelSpec[] {
  const at = new Map(layout.map((l) => [l.i, l]));
  return panels.map((p) => {
    const l = at.get(p.id);
    if (!l) return p;
    const next = { x: l.x, y: l.y, w: l.w, h: l.h };
    const same =
      next.x === p.layout.x &&
      next.y === p.layout.y &&
      next.w === p.layout.w &&
      next.h === p.layout.h;
    return same ? p : { ...p, layout: next };
  });
}

/** A copy of a panel, with a new ID, placed below the others. */
export function duplicate(panels: PanelSpec[], id: string): PanelSpec[] {
  const p = panels.find((q) => q.id === id);
  if (!p) return panels;
  const copy = { ...structuredClone(p), id: newPanelId(panels, p.id.replace(/_\d+$/, '')) };
  copy.layout = placeBelow(panels, p.layout.w, p.layout.h);
  return [...panels, copy];
}
