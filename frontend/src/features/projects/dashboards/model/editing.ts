/** Editing a dashboard spec in forms: pure, so it's tested without a browser. */
import { isBounds, type DashboardSpec, type Where } from './dashboard';

/** ``spec`` with every ``$old`` (as a whole name) changed to ``$name``. */
export function renameVariable(spec: DashboardSpec, old: string, name: string): DashboardSpec {
  const text = JSON.stringify(spec).replace(
    new RegExp(`\\$${old}(?![A-Za-z0-9_])`, 'g'),
    `$${name}`
  );
  const next = JSON.parse(text) as DashboardSpec;
  next.variables = Object.fromEntries(
    Object.entries(next.variables ?? {}).map(([k, v]) => [k === old ? name : k, v])
  );
  return next;
}

/** ``o`` without keys that are undefined, empty strings or empty lists. */
export function omitEmpty<T extends object>(o: T): T {
  return Object.fromEntries(
    Object.entries(o).filter(
      ([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0)
    )
  ) as T;
}

/** A variable name for choosing ``column``: a short one, not yet taken. */
export function variableFor(spec: DashboardSpec, column: string): string {
  const short: Record<string, string> = {
    secondary_dataset: 'forecast',
    primary_series_key: 'series',
  };
  const base = short[column] ?? column.replace(/^(primary|secondary)_/, '').replace(/_bin$/, '');
  const taken = new Set(Object.keys(spec.variables ?? {}));
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}${n}`;
  return name;
}

/** ``where`` with its value filters replaced by ``next`` (``ranges`` false) or its ranges. */
export function rewrite(
  where: Where | undefined,
  ranges: boolean,
  next: [string, Where[string]][]
): Where | undefined {
  const kept = Object.entries(where ?? {}).filter(([, v]) => isBounds(v) !== ranges);
  const all = [...kept, ...next];
  return all.length ? Object.fromEntries(all) : undefined;
}

/** A bound as typed: a number, a variable (``$min``), or nothing. */
export function typedBound(text: string): number | string | undefined {
  const t = text.trim();
  if (t === '') return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : t;
}
