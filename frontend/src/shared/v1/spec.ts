/**
 * Reading an evaluation spec (teehr-core's schema, typed from the API): the columns a
 * stage's results are grouped by, and for each the values the spec fixes, in the order
 * the spec gives them, labeled as the engine labels them.
 *
 * The spec says what a column can hold and in what order; `distinct` says which of
 * those the results have. A dashboard intersects the two.
 */

import type { components } from './schema';

type Schemas = components['schemas'];
export type EvaluationSpec = Schemas['EvaluationSpec'];
export type Stage = Schemas['Stage'];
type Field = NonNullable<EvaluationSpec['fields']>[number];

/** A rolled-up column's value on rows aggregated across it (engine: `ALL_LABEL`). */
export const ALL = '(all)';
/** The grouping-set column (stages with `rollup` / `grouping_sets`). */
export const GROUPING = 'grouping';
/** The column `reduce` puts its statistic in (engine: `STAT`). */
export const STAT = 'stat';

export interface Dimension {
  /** The results column. */
  column: string;
  /** Its values in the spec's order, when the spec fixes them; else null (data only). */
  values: string[] | null;
  /** Whether a grouping set aggregates across it (some rows hold `ALL`). */
  rolledUp: boolean;
}

/**
 * A duration as the engine labels it: whole hours `6h`, else minutes `90min`
 * (`format_hours_label`). Accepts ISO 8601 days, hours, minutes and seconds.
 */
export function hoursLabel(iso: string): string {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) throw new Error(`not a duration in days to seconds: ${iso}`);
  const [, d, h, min, s] = m.map((x) => Number(x ?? 0));
  const seconds = ((d * 24 + h) * 60 + min) * 60 + s;
  return seconds % 3600 === 0 ? `${seconds / 3600}h` : `${Math.floor(seconds / 60)}min`;
}

/**
 * A lead time bins field's labels, in order (open ends included: the data says which
 * occur). Width-based bins have no fixed set: null.
 *
 * @example
 * leadTimeLabels({ name: 'b', fn: 'lead_time_bins', edges: ['PT0H', 'PT6H'], closed: 'right' })
 * // ['(-inf, 0h]', '(0h, 6h]', '(6h, inf)']
 */
export function leadTimeLabels(field: Schemas['LeadTimeBinsField']): string[] | null {
  if (!field.edges) return null;
  const right = field.closed === 'right';
  const edges = field.edges.map(hoursLabel);
  const label = (lo: string | null, hi: string | null) =>
    `${right || lo === null ? '(' : '['}${lo ?? '-inf'}, ${hi ?? 'inf'}${right && hi !== null ? ']' : ')'}`;
  return [
    label(null, edges[0]),
    ...edges.slice(0, -1).map((e, i) => label(e, edges[i + 1])),
    label(edges[edges.length - 1], null),
  ];
}

function hours(bound: string): number {
  if (bound === '-inf') return -Infinity;
  if (bound === 'inf') return Infinity;
  const m = /^(-?\d+)(h|min)$/.exec(bound);
  if (!m) return NaN;
  return m[2] === 'h' ? Number(m[1]) : Number(m[1]) / 60;
}

/** Where a lead time bin label (`(0h, 6h]`) starts, in hours; NaN for other text. */
export function leadTimeLabelStart(label: string): number {
  if (!/^[[(]/.test(label)) return NaN;
  return hours(label.slice(1, -1).split(', ')[0]);
}

/** Order lead time bin labels (e.g. from data) by where they start, then end. */
export function compareLeadTimeLabels(a: string, b: string): number {
  const bounds = (label: string) => label.slice(1, -1).split(', ').map(hours);
  const [a0, a1] = bounds(a);
  const [b0, b1] = bounds(b);
  return a0 - b0 || a1 - b1 || a.localeCompare(b);
}

/** Each grouping set's name, as in the `grouping` column (engine: `set_names`). */
export function groupingNames(stage: Stage): string[] {
  const sets =
    stage.grouping_sets ??
    (stage.rollup
      ? stage.rollup.map((_, i) => stage.rollup!.slice(0, stage.rollup!.length - i))
      : null);
  if (!sets) return [];
  const all = stage.rollup ? [...sets, []] : sets;
  const last = all.map((s) => (s.length ? s[s.length - 1] : 'all'));
  if (new Set(last).size === last.length) return last;
  return all.map((s) => (s.length ? s.join('+') : 'all'));
}

function inputLabel(input: Schemas['InputRef'] | Schemas['GeneratedInput']): string {
  return 'dataset' in input ? input.dataset : (input.name ?? input.generate);
}

/** The secondary inputs as the spec names them (one or a list). */
export function secondaryLabels(spec: EvaluationSpec): string[] {
  const s = spec.inputs.secondary;
  return (Array.isArray(s) ? s : [s]).map(inputLabel);
}

function fieldValues(field: Field): string[] | null {
  if (!('fn' in field)) return null; // an expression: values from the data
  if (field.fn === 'lead_time_bins') return leadTimeLabels(field);
  if (field.fn === 'conditions') {
    return [...(field.all === false ? [] : ['all']), ...Object.keys(field.levels)];
  }
  return null;
}

/**
 * The columns stage `index`'s results are grouped by, each with the values the spec
 * fixes (in order) and whether it's rolled up.
 */
export function stageDimensions(spec: EvaluationSpec, index = 0): Dimension[] {
  const stage = spec.aggregate[index];
  if (!stage) throw new Error(`the spec has no stage ${index}`);
  const rolled = new Set([...(stage.rollup ?? []), ...(stage.grouping_sets ?? []).flat()]);
  const columns = [
    ...(stage.group_by ?? []),
    ...[...rolled].filter((c) => !(stage.group_by ?? []).includes(c)),
  ];
  const fields = new Map((spec.fields ?? []).map((f) => [f.name, f]));
  const out: Dimension[] = columns.map((column) => {
    let values: string[] | null = null;
    const field = fields.get(column);
    if (field) values = fieldValues(field);
    else if (column === 'secondary_dataset') values = secondaryLabels(spec);
    else if (column === STAT && spec.reduce) values = [...spec.reduce.stats];
    return { column, values, rolledUp: rolled.has(column) };
  });
  const names = groupingNames(stage);
  if (names.length) out.push({ column: GROUPING, values: names, rolledUp: false });
  return out;
}

/**
 * A bootstrap quantile's column suffix (engine: `quantile_suffix`):
 * 0.05 -> `q05`, 0.975 -> `q97_5`.
 */
export function quantileSuffix(q: number): string {
  const pct = Math.round(q * 100 * 1e6) / 1e6;
  return Number.isInteger(pct)
    ? `q${String(pct).padStart(2, '0')}`
    : `q${String(pct).replace('.', '_')}`;
}

export interface ResultColumns {
  /** Metric columns (and any others the stage adds), in the results' order. */
  metrics: string[];
  /** Each bootstrapped metric's interval columns, low to high. */
  intervals: Record<string, string[]>;
}

/**
 * Split a stage's result columns (from the plan, `PlannedStageOut.columns`, or the
 * results dataset's columns, less `group_by`) into metrics and their intervals. The
 * columns come from the API: the engine names them (suffixes for `side`, transforms,
 * `as`), so they aren't rebuilt here.
 */
export function resultColumns(stage: Stage, columns: string[]): ResultColumns {
  const quantiles = [...(stage.bootstrap?.quantiles ?? [0.05, 0.95])].sort((a, b) => a - b);
  const suffixes = quantiles.map(quantileSuffix);
  const all = new Set(columns);
  const intervals: Record<string, string[]> = {};
  const interval = new Set<string>();
  for (const c of columns) {
    const found = suffixes.map((sfx) => `${c}_${sfx}`);
    if (stage.bootstrap && found.every((f) => all.has(f))) {
      intervals[c] = found;
      found.forEach((f) => interval.add(f));
    }
  }
  return { metrics: columns.filter((c) => !interval.has(c)), intervals };
}
