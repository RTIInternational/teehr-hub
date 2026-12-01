/**
 * Filters in the shared expression language (a SQL subset the API checks against an
 * allow-list), built from values rather than joined strings, so quoting is never
 * left to the caller.
 *
 * @example
 * and(eq('secondary_dataset', 'public.nwm31_short_range'), eq('flow', 'all'))
 * // "(secondary_dataset = 'public.nwm31_short_range') AND (flow = 'all')"
 */

export type Literal = string | number | boolean | null;
/** An expression in the shared language. */
export type Filter = string;

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A column name, checked (no quoting of names: the API's columns don't need it). */
export function column(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`not a column name: ${JSON.stringify(name)}`);
  return name;
}

/** A value as the language writes it: strings quoted, quotes doubled. */
export function literal(value: Literal): string {
  if (value === null) return 'NULL';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`not a finite number: ${value}`);
    return String(value);
  }
  return `'${value.replaceAll("'", "''")}'`;
}

/** `column = value` (`IS NULL` for null). */
export function eq(name: string, value: Literal): Filter {
  return value === null ? `${column(name)} IS NULL` : `${column(name)} = ${literal(value)}`;
}

/** `column <> value` (`IS NOT NULL` for null). */
export function ne(name: string, value: Literal): Filter {
  return value === null ? `${column(name)} IS NOT NULL` : `${column(name)} <> ${literal(value)}`;
}

/** `column IN (...)`; no values matches nothing. */
export function isIn(name: string, values: readonly Literal[]): Filter {
  if (values.length === 0) return 'FALSE';
  return `${column(name)} IN (${values.map(literal).join(', ')})`;
}

export function gt(name: string, value: number | string): Filter {
  return `${column(name)} > ${literal(value)}`;
}

export function gte(name: string, value: number | string): Filter {
  return `${column(name)} >= ${literal(value)}`;
}

export function lt(name: string, value: number | string): Filter {
  return `${column(name)} < ${literal(value)}`;
}

export function lte(name: string, value: number | string): Filter {
  return `${column(name)} <= ${literal(value)}`;
}

function join(op: 'AND' | 'OR', parts: (Filter | null | undefined | false)[]): Filter | undefined {
  const kept = parts.filter((p): p is Filter => Boolean(p));
  if (kept.length === 0) return undefined;
  if (kept.length === 1) return kept[0];
  return kept.map((p) => `(${p})`).join(` ${op} `);
}

/** All of `parts` (empty ones skipped); undefined when none are left: no filter. */
export function and(...parts: (Filter | null | undefined | false)[]): Filter | undefined {
  return join('AND', parts);
}

/** Any of `parts` (empty ones skipped), each parenthesized. */
export function or(...parts: (Filter | null | undefined | false)[]): Filter | undefined {
  return join('OR', parts);
}
