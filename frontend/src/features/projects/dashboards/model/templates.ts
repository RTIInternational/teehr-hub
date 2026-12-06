/**
 * Templates a new dashboard starts from, each built around one evaluation's latest
 * results. Results often stack several rollup levels in one table (a ``grouping`` column,
 * with ``(all)`` in the columns a level rolls up): each panel keeps one level, and the
 * columns that still vary there become variables at the top of the page, so every panel
 * draws one value per mark. Pure, so it's tested without a browser.
 */
import type { Row } from '@/shared/v1';

import {
  defaultMetric,
  groupColumns,
  PREFERRED,
  type DashboardSpec,
  type PanelSpec,
  type ValuesSpec,
  type VariableSpec,
  type Where,
} from './dashboard';
import { cellText, label } from './format';
import { metricColumns, ordered } from './results';

/** What a dashboard template builds from: an evaluation, its latest results and its spec. */
export interface TemplateInput {
  evaluation: string;
  /** Rows of its latest successful run's results (every level of them). */
  rows: Row[];
  /** Whether the results have places (a map can draw them). */
  placed: boolean;
  /** The evaluation's spec: a hydrograph reads its datasets and how they pair. */
  spec: Record<string, unknown>;
}

export interface DashboardTemplate {
  id: string;
  title: string;
  blurb: string;
  /** Why the template doesn't suit these results (null: it does). */
  unfit: (t: TemplateInput) => string | null;
  build: (t: TemplateInput) => DashboardSpec;
}

const SITE = 'primary_series_key';
const FORECAST = 'secondary_dataset';
const LEAD = 'lead_time_bin';
/** What a level puts in the columns it rolls up. */
const ROLLED = '(all)';
/** Columns that say how a row was made, not what it's about. */
const BOOKKEEPING = new Set(['grouping', 'run_id', 'engine_version']);
/** Short names for the variables that choose these columns. */
const NAMES: Record<string, string> = {
  [FORECAST]: 'forecast',
  [SITE]: 'gage',
  [LEAD]: 'lead_time',
};
/** How those variables are labelled at the top of the page. */
const LABELS: Record<string, string> = {
  [FORECAST]: 'Forecast',
  [SITE]: 'Site',
  [LEAD]: 'Lead time',
};
/** Values a variable starts at when it has them (the whole, or the usual statistic). */
const PREFERRED_VALUES = ['all', ROLLED, 'mean'];

/** One rollup level of results: its rows, and the filter that keeps just them. */
export interface Level {
  rows: Row[];
  where: Where;
}

/** Results' rollup levels (one per ``grouping`` value); all the rows when there's none. */
export function levels(rows: Row[]): Level[] {
  if (!rows.length || !('grouping' in rows[0])) return [{ rows, where: {} }];
  const names = [...new Set(rows.map((r) => cellText(r.grouping)))];
  return names.map((name) => ({
    rows: rows.filter((r) => cellText(r.grouping) === name),
    where: { grouping: name },
  }));
}

const rolledUp = (rows: Row[], column: string) =>
  rows.length > 0 && rows.every((r) => cellText(r[column]) === ROLLED);

/** The coarsest level that keeps every ``need`` column (rolls none of them up); null when
 * the results don't have them all. */
export function levelFor(rows: Row[], need: string[]): Level | null {
  const groups = groupColumns(rows);
  if (need.some((c) => !groups.includes(c))) return null;
  const fits = levels(rows).filter((l) => need.every((c) => !rolledUp(l.rows, c)));
  const coarseness = (l: Level) => groups.filter((c) => rolledUp(l.rows, c)).length;
  return (
    [...fits].sort((a, b) => coarseness(b) - coarseness(a) || a.rows.length - b.rows.length)[0] ??
    null
  );
}

const distinct = (rows: Row[], column: string) => [
  ...new Set(rows.map((r) => cellText(r[column]))),
];

/** The columns that still vary within a level, apart from ``used`` (and bookkeeping). */
export function facets(level: Level, used: string[]): string[] {
  return groupColumns(level.rows).filter(
    (c) => !BOOKKEEPING.has(c) && !used.includes(c) && distinct(level.rows, c).length > 1
  );
}

/** The metrics worth choosing: the usual ones first, then the rest, without counts or
 * bootstrap bounds (``kge_q2_5``). */
export function metricOptions(rows: Row[]): string[] {
  const all = metricColumns(rows, groupColumns(rows));
  const bound = /^(.*)_q\d+(_\d+)?$/;
  const metrics = all.filter((m) => {
    const b = bound.exec(m);
    return !/(^|_)count$/.test(m) && !(b && all.includes(b[1]));
  });
  const first = PREFERRED.filter((m) => metrics.includes(m));
  return [...first, ...metrics.filter((m) => !first.includes(m))].slice(0, 12);
}

/** A hydrograph's datasets, from the evaluation's spec: its observed dataset, the datasets
 * it predicts with (not generated references) and how they pair. Null when it has none. */
export function valuesFor(spec: Record<string, unknown>): Omit<ValuesSpec, 'series'> | null {
  const inputs = (spec.inputs ?? {}) as { primary?: { dataset?: string }; secondary?: unknown };
  const pair = (spec.pair ?? {}) as { relation?: string; on_attribute?: string };
  const secondary = (Array.isArray(inputs.secondary) ? inputs.secondary : [inputs.secondary])
    .map((p) => (p as { dataset?: string } | undefined)?.dataset)
    .filter((d): d is string => Boolean(d));
  const primary = inputs.primary?.dataset;
  if (!primary || secondary.length === 0) return null;
  const how = pair.relation
    ? { relation: pair.relation }
    : pair.on_attribute
      ? { on_attribute: pair.on_attribute }
      : {};
  return { primary, secondary: secondary.length === 1 ? secondary[0] : secondary, ...how };
}

/** A dashboard being built: its variables, made as panels ask for them. */
class Draft {
  readonly variables: Record<string, VariableSpec> = {};
  readonly source: { evaluation: string };
  readonly evaluation: string;

  constructor(evaluation: string, rows: Row[]) {
    this.evaluation = evaluation;
    this.source = { evaluation };
    const metrics = metricOptions(rows);
    const metric = defaultMetric(rows, groupColumns(rows));
    if (metrics.length)
      this.variables.metric = {
        label: 'Metric',
        options: metrics,
        default: metric && metrics.includes(metric) ? metric : metrics[0],
      };
  }

  get metric(): string | undefined {
    return this.variables.metric ? '$metric' : undefined;
  }

  /** A variable choosing one of ``column``'s values at ``level`` (made once): ``$name``. */
  choose(column: string, level: Level, name?: string, title?: string): string {
    const made = Object.entries(this.variables).find(([, v]) => v.from?.column === column);
    if (made) return `$${made[0]}`;
    let n = name ?? NAMES[column] ?? column;
    while (n in this.variables) n = `${n}_2`;
    const values = distinct(level.rows, column);
    const start = PREFERRED_VALUES.find((v) => values.includes(v));
    const where = Object.keys(level.where).length ? level.where : undefined;
    this.variables[n] = compact({
      label: title ?? LABELS[column] ?? label(column),
      from: compact({ evaluation: this.evaluation, column, where }),
      default: start,
    });
    return `$${n}`;
  }

  /** A filter keeping ``level`` and one value (a variable) of each of its other columns. */
  where(level: Level, used: string[]): Where {
    const chosen = facets(level, used).map((c) => [c, this.choose(c, level)]);
    return { ...level.where, ...Object.fromEntries(chosen) };
  }

  spec(title: string, panels: PanelSpec[]): DashboardSpec {
    return { title, variables: this.variables, panels: panels.map(compact) };
  }
}

/** ``o`` without keys left undefined (so the YAML lists only what's set). */
function compact<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** The level with one row per site (and forecast): the coarsest that keeps the site. */
const perSite = (rows: Row[]) => levelFor(rows, [SITE]) ?? levels(rows)[0];

/** Headline numbers, where sites are and how the metric spreads over them, and a ranking. */
export function overviewFrom({ evaluation, rows, placed }: TemplateInput): DashboardSpec {
  const d = new Draft(evaluation, rows);
  const level = perSite(rows);
  const where = d.where(level, [SITE]);
  const y = d.metric ?? '';
  const source = d.source;
  const panels: PanelSpec[] = [
    {
      id: 'median',
      type: 'stat',
      title: 'Median $metric',
      source,
      where,
      value: { column: y, reduce: 'median', over: [SITE] },
      layout: { x: 0, y: 0, w: 3, h: 3 },
    },
    {
      id: 'sites',
      type: 'stat',
      title: 'Sites',
      source,
      where,
      value: { column: y, reduce: 'count', over: [SITE] },
      layout: { x: 3, y: 0, w: 3, h: 3 },
    },
    {
      id: 'about',
      type: 'text',
      text: `## ${evaluation}\nHow **${evaluation}**'s latest run did across its sites. Choose what to show at the top of the page.`,
      layout: { x: 6, y: 0, w: 6, h: 3 },
    },
  ];
  if (placed)
    panels.push({
      id: 'map',
      type: 'map',
      title: '$metric by site',
      source,
      where,
      color: y,
      layout: { x: 0, y: 3, w: 7, h: 9 },
    });
  panels.push(
    {
      id: 'spread',
      type: 'cdf',
      title: '$metric across sites',
      source,
      where,
      x: y,
      layout: placed ? { x: 7, y: 3, w: 5, h: 9 } : { x: 0, y: 3, w: 12, h: 9 },
    },
    {
      id: 'ranking',
      type: 'table',
      title: 'Sites by $metric',
      source,
      where,
      columns: [SITE, ...(groupColumns(rows).includes(FORECAST) ? [FORECAST] : []), y],
      sort: { [y]: 'desc' },
      layout: { x: 0, y: 12, w: 12, h: 8 },
    }
  );
  return d.spec(`${evaluation}: overview`, panels);
}

/** Click a site on the map: its hydrograph, its metric across lead time, its results. */
export function sitesFrom({ evaluation, rows, spec }: TemplateInput): DashboardSpec {
  const d = new Draft(evaluation, rows);
  const level = perSite(rows);
  const gage = d.choose(SITE, level);
  const where = d.where(level, [SITE]);
  const values = valuesFor(spec);
  const source = d.source;
  const lead = levelFor(rows, [SITE, LEAD]);
  const byLead = lead && ordered(distinct(lead.rows, LEAD));
  const panels: PanelSpec[] = [
    {
      id: 'about',
      type: 'text',
      text: `## ${evaluation}\nClick a site on the map, or choose one above: its ${values ? 'hydrograph, ' : ''}${byLead ? 'skill by lead time ' : ''}and results follow.`,
      layout: { x: 0, y: 0, w: 12, h: 2 },
    },
    {
      id: 'map',
      type: 'map',
      title: '$metric by site',
      source,
      where,
      select: gage,
      color: d.metric,
      layout: { x: 0, y: 2, w: values ? 6 : 12, h: 9 },
    },
  ];
  if (values)
    panels.push({
      id: 'hydrograph',
      type: 'line',
      title: 'Observed and forecast at $gage',
      source: { values: { ...values, series: gage, period: 'P30D' } },
      layout: { x: 6, y: 2, w: 6, h: 9 },
    });
  if (lead && byLead)
    panels.push({
      id: 'lead',
      type: 'line',
      title: '$metric by lead time at $gage',
      source,
      where: { ...d.where(lead, [SITE, LEAD, FORECAST]), [SITE]: gage },
      x: LEAD,
      y: d.metric,
      series: groupColumns(rows).includes(FORECAST) ? FORECAST : undefined,
      layout: { x: 0, y: 11, w: 6, h: 8 },
    });
  panels.push({
    id: 'site',
    type: 'table',
    title: 'Results at $gage',
    source,
    where: { ...level.where, [SITE]: gage },
    layout: byLead ? { x: 6, y: 11, w: 6, h: 8 } : { x: 0, y: 11, w: 12, h: 8 },
  });
  return d.spec(`${evaluation}: sites`, panels);
}

/** The forecasts side by side: the metric's spread over sites, two metrics against each
 * other, and a table. */
export function compareFrom({ evaluation, rows }: TemplateInput): DashboardSpec {
  const d = new Draft(evaluation, rows);
  const level = levelFor(rows, [SITE, FORECAST]) ?? perSite(rows);
  const where = d.where(level, [SITE, FORECAST]);
  const source = d.source;
  const metrics = metricOptions(rows);
  const y = d.metric ?? '';
  const panels: PanelSpec[] = [
    {
      id: 'about',
      type: 'text',
      text: `## ${evaluation}\nEach forecast of **${evaluation}**, side by side: one curve or colour per forecast.`,
      layout: { x: 0, y: 0, w: 12, h: 2 },
    },
    {
      id: 'spread',
      type: 'cdf',
      title: '$metric across sites',
      source,
      where,
      x: y,
      series: FORECAST,
      layout: { x: 0, y: 2, w: metrics.length > 1 ? 7 : 12, h: 9 },
    },
  ];
  if (metrics.length > 1) {
    d.variables.against = {
      label: 'Against',
      options: metrics,
      default: metrics.find((m) => m !== d.variables.metric?.default),
    };
    panels.push({
      id: 'against',
      type: 'scatter',
      title: '$metric against $against, by site',
      source,
      where,
      x: '$against',
      y,
      series: FORECAST,
      layout: { x: 7, y: 2, w: 5, h: 9 },
    });
  }
  panels.push({
    id: 'results',
    type: 'table',
    title: 'Sites and forecasts by $metric',
    source,
    where,
    columns: [SITE, FORECAST, y],
    sort: { [y]: 'desc' },
    layout: { x: 0, y: 11, w: 12, h: 8 },
  });
  return d.spec(`${evaluation}: forecasts compared`, panels);
}

const bySite = ({ rows }: TemplateInput) =>
  groupColumns(rows).includes(SITE) ? null : "its results aren't by site (primary_series_key)";
const measured = ({ rows }: TemplateInput) =>
  metricOptions(rows).length ? null : 'its results have no metrics';

/** Templates a new dashboard can start from, each built from one evaluation. */
export const DASHBOARD_TEMPLATES: DashboardTemplate[] = [
  {
    id: 'overview',
    title: 'Overview',
    blurb: 'Headline numbers, a map of the metric, its spread over sites, and the sites ranked.',
    unfit: (t) => bySite(t) ?? measured(t),
    build: overviewFrom,
  },
  {
    id: 'sites',
    title: 'Site explorer',
    blurb: 'Click a site on the map: its hydrograph, its skill by lead time, and its results.',
    unfit: (t) =>
      bySite(t) ??
      measured(t) ??
      (t.placed ? null : "its results aren't placed on a map (its primary dataset has no layer)"),
    build: sitesFrom,
  },
  {
    id: 'compare',
    title: 'Compare forecasts',
    blurb: 'Each forecast’s spread over sites, two metrics against each other, and a table.',
    unfit: (t) =>
      bySite(t) ??
      measured(t) ??
      (distinct(t.rows, FORECAST).filter((f) => f !== ROLLED).length > 1
        ? null
        : 'it has one forecast (secondary_dataset)'),
    build: compareFrom,
  },
];
