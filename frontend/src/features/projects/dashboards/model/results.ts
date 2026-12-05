/** Choosing which result rows to show: facts about a key, and selects that only offer
 * combinations that exist. */
import type { Row } from '@/shared/v1';

import { cellText } from './format';

/** Whether ``column`` is a fact about the ``keys`` columns: each key has one value of it. */
export function determinedBy(rows: Row[], keys: string[], column: string): boolean {
  if (keys.length === 0) return false;
  const seen = new Map<string, string>();
  return rows.every((r) => {
    const key = JSON.stringify(keys.map((k) => r[k] ?? null));
    const value = JSON.stringify(r[column] ?? null);
    if (seen.has(key) && seen.get(key) !== value) return false;
    seen.set(key, value);
    return true;
  });
}

export interface Facets {
  /** The values each select offers, given the selects before it. */
  options: Record<string, string[]>;
  /** What each select shows (the choice, or its first option when the choice isn't one). */
  selected: Record<string, string>;
  /** The rows matching every select. */
  rows: Row[];
}

/** Cascading selects: each offers only the values left by the ones before it. */
export function facets(rows: Row[], keys: string[], chosen: Record<string, string>): Facets {
  const options: Record<string, string[]> = {};
  const selected: Record<string, string> = {};
  let left = rows;
  for (const k of keys) {
    const values = [...new Set(left.map((r) => cellText(r[k])))].sort();
    options[k] = values;
    selected[k] = values.includes(chosen[k]) ? chosen[k] : values[0];
    left = left.filter((r) => cellText(r[k]) === selected[k]);
  }
  return { options, selected, rows: left };
}

/** Metric columns: numbers that aren't grouping columns or bootstrap interval bounds. */
export function metricColumns(rows: Row[], groupBy: string[]): string[] {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return cols.filter(
    (c) =>
      !groupBy.includes(c) && !/_q\d+(_\d+)?$/.test(c) && rows.some((r) => typeof r[c] === 'number')
  );
}

/** A metric's bootstrap interval columns (lower, upper), when the results have them. */
export function intervalColumns(columns: string[], metric: string): [string, string] | null {
  const level = (c: string) => Number(c.slice(metric.length + 2).replace('_', '.'));
  const qs = columns.filter(
    (c) => c.startsWith(`${metric}_q`) && /^\d/.test(c.slice(metric.length + 2))
  );
  const lo = qs.filter((c) => level(c) < 50).sort((a, b) => level(a) - level(b))[0];
  const hi = qs.filter((c) => level(c) > 50).sort((a, b) => level(b) - level(a))[0];
  return lo && hi ? [lo, hi] : null;
}

const BIN = /^[[(](-?[\d.]+|-inf)(h|min)?, /;

/** Whether values have an order of their own: lead-time bins, dates or numbers. */
export function ordered(values: string[]): boolean {
  return values.every(
    (v) => BIN.test(v) || /^\d{4}-\d{2}-\d{2}/.test(v) || !Number.isNaN(Number(v))
  );
}

/** Values in their own order (bins by where they start, dates by time, numbers by value). */
export function order(values: string[]): string[] {
  const key = (v: string) => {
    const m = v.match(BIN);
    if (m) return m[1] === '-inf' ? -Infinity : Number(m[1]) * (m[2] === 'h' ? 60 : 1);
    if (/^\d{4}-\d{2}-\d{2}/.test(v)) return new Date(v).getTime();
    return Number(v);
  };
  return [...values].sort((a, b) => key(a) - key(b));
}
