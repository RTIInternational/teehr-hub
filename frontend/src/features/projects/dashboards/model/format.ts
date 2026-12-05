/**
 * Display formatting for tables and detail lists: readable labels and values, with the
 * exact value kept for a tooltip (technical users can always see what's underneath).
 */

import { ALIASES } from './metricNames';

/**
 * A cell's value as text: strings as they are, numbers and booleans as written, empty
 * for null, JSON for anything else (never "[object Object]").
 *
 * @example
 * cellText(null)       // ''
 * cellText(3.5)        // '3.5'
 * cellText({ a: 1 })   // '{"a":1}'
 */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value);
}

/** Labels for columns whose humanized name isn't clear enough. */
const LABELS: Record<string, string> = {
  created_at: 'Created',
  updated_at: 'Updated',
  started_at: 'Started',
  finished_at: 'Finished',
  expires_at: 'Expires',
  last_used_at: 'Last used',
  rows_paired: 'Pairs',
  result_rows: 'Result rows',
  rows_done: 'Rows loaded',
  primary_series_key: 'Primary series',
  secondary_series_key: 'Secondary series',
  secondary_dataset: 'Secondary',
  series_key: 'Series',
  location_key: 'Location',
  value_time: 'Value time',
  reference_time: 'Issued',
  period: 'Period',
  time_partition: 'Partitioned by',
  spec_hash: 'Spec hash',
  created_by: 'By',
  evaluation_version: 'Version',
  input_snapshots: 'Input snapshots',
  engine_version: 'Engine',
  geometry_type: 'Geometry',
  crs: 'CRS',
  ptid: 'PTID',
  id: 'ID',
  null_reason: 'Note',
  drainage_area_mi2: 'Drainage area (mi²)',
};

/** Metric and abbreviation words shown in capitals. */
const UPPER = new Set([
  "rmse", "mae", "mse", "mape", "smape", "nmae", "nrmse", "mase", "nse", "nnse", "kge", "rsr",
  "crps", "pod", "pofd", "far", "csi", "dm", "id", "crs", "fdc", "ba", "iso",
]); // prettier-ignore

/** Metrics shown by their acronym: canonical name -> the alias whose first word is in UPPER. */
const SHORT: [string, string][] = Object.entries(ALIASES)
  .filter(([alias]) => UPPER.has(alias.split('_')[0]) && alias !== 'mae' && alias !== 'mse')
  .map(([alias, name]): [string, string] => [name, alias])
  .sort((a, b) => b[0].length - a[0].length);

/**
 * Turn a column name into a label: ``mape_q97_5`` -> "MAPE q97.5",
 * ``root_mean_square_error_skill`` -> "RMSE skill".
 */
export function label(column: string): string {
  if (LABELS[column]) return LABELS[column];
  for (const [name, alias] of SHORT) {
    if (column === name || column.startsWith(`${name}_`))
      return label(alias + column.slice(name.length));
  }
  const q = column.match(/^(.*)_q(\d+)(?:_(\d+))?$/);
  if (q) return `${label(q[1])} q${q[2]}${q[3] ? '.' + q[3] : ''}`;
  const words = column.split('_').filter(Boolean);
  const out = words.map((w) => (UPPER.has(w) ? w.toUpperCase() : w));
  if (out.length && !UPPER.has(words[0])) out[0] = out[0][0].toUpperCase() + out[0].slice(1);
  return out.join(' ');
}

export type Kind =
  | 'int'
  | 'float'
  | 'id'
  | 'datetime'
  | 'hash'
  | 'text'
  | 'json'
  | 'bool'
  | 'empty';

const ISO = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const HASH = /^[0-9a-f]{32,}$/i;
const ID_COLUMN = /(^|_)(id|ptid|code|year|version|number|feature_id|index|rank)$/;

/** What a column holds, judged from its values (and, for numbers that are ids, its name). */
export function kindOf(column: string, values: unknown[]): Kind {
  const present = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (present.length === 0) return 'empty';
  if (present.every((v) => typeof v === 'number')) {
    if (ID_COLUMN.test(column)) return 'id';
    return present.every((v) => Number.isInteger(v)) ? 'int' : 'float';
  }
  if (present.every((v) => typeof v === 'boolean')) return 'bool';
  if (present.every((v) => typeof v === 'string' && ISO.test(v))) return 'datetime';
  if (present.every((v) => typeof v === 'string' && HASH.test(v))) return 'hash';
  if (present.some((v) => typeof v === 'object')) return 'json';
  return 'text';
}

/** Decimals that show about four significant figures of a column's typical value. */
export function decimalsFor(values: unknown[]): number {
  const nums = values.filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v !== 0
  );
  if (nums.length === 0) return 2;
  const mags = nums.map((v) => Math.abs(v)).sort((a, b) => a - b);
  const typical = mags[Math.floor((mags.length - 1) / 2)];
  return Math.min(6, Math.max(0, 3 - Math.floor(Math.log10(typical))));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A UTC time as ``2026-10-20 19:59`` (with seconds when they aren't zero). */
export function utc(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const p = (n: number) => String(n).padStart(2, '0');
  const base = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  return d.getUTCSeconds() ? `${base}:${p(d.getUTCSeconds())}` : base;
}

/** A recent time as ``5 min ago`` / ``3 h ago``, older ones as ``Oct 18``. */
export function ago(value: string, now: Date = new Date()): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const secs = (now.getTime() - d.getTime()) / 1000;
  if (secs < 0) return utc(value).slice(0, 16); // in the future (e.g. expiry)
  if (secs < 60) return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} h ago`;
  if (secs < 7 * 86400) return `${Math.floor(secs / 86400)} d ago`;
  const year = d.getUTCFullYear() === now.getUTCFullYear() ? '' : ` ${d.getUTCFullYear()}`;
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${year}`;
}

export interface Shown {
  text: string;
  /** The exact value, for a tooltip, when the text abbreviates it. */
  title?: string;
  numeric?: boolean;
  mono?: boolean;
}

/** Show one value of a column of ``kind`` (``decimals`` for floats). */
export function show(column: string, value: unknown, kind: Kind, decimals = 2): Shown {
  if (value === null || value === undefined || value === '') return { text: '' };
  switch (kind) {
    case 'int':
      return { text: (value as number).toLocaleString('en-US'), numeric: true };
    case 'float': {
      const v = value as number;
      if (!Number.isFinite(v)) return { text: String(v), numeric: true };
      const text = v.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      return { text, title: String(v), numeric: true };
    }
    case 'id':
      return { text: cellText(value), numeric: true };
    case 'datetime': {
      const s = value as string;
      const text = column.endsWith('_at') ? ago(s) : utc(s);
      return { text, title: s };
    }
    case 'hash': {
      const s = value as string;
      return { text: s.slice(0, 10), title: s, mono: true };
    }
    case 'bool':
      return { text: value ? 'yes' : 'no' };
    case 'json': {
      const s = JSON.stringify(value);
      return s.length > 80
        ? { text: s.slice(0, 77) + '…', title: s, mono: true }
        : { text: s, mono: true };
    }
    default: {
      const s = cellText(value);
      return s.length > 80 ? { text: s.slice(0, 77) + '…', title: s } : { text: s };
    }
  }
}

/** Show a single value (detail lists): its kind judged from the value alone. */
export function showOne(column: string, value: unknown): Shown {
  const kind = kindOf(column, [value]);
  return show(column, value, kind, typeof value === 'number' ? decimalsFor([value]) : 2);
}
