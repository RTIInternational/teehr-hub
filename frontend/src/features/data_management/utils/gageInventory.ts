/**
 * What the public datasets hold at one gage, from their series inventories (ADR-0023 in
 * teehr-cloud-core). A dataset's series at the gage are those its series table puts
 * there (`location_key`), and those a crosswalk links to them (e.g. a USGS gage to its
 * NWM reach): one hop, either way.
 */

export type CrosswalkLink = {
  leftTable: string;
  rightTable: string;
  rows: { left_key: string; right_key: string }[];
};

/** Series keys per series table: those at the gage, then those crosswalked to them. */
export function seriesAtGage(
  direct: Map<string, string[]>,
  crosswalks: CrosswalkLink[]
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (table: string, key: string) => {
    if (!out.has(table)) out.set(table, new Set());
    out.get(table)!.add(key);
  };
  for (const [table, keys] of direct) keys.forEach((k) => add(table, k));
  for (const c of crosswalks) {
    const left = new Set(direct.get(c.leftTable) ?? []);
    const right = new Set(direct.get(c.rightTable) ?? []);
    for (const r of c.rows) {
      if (left.has(r.left_key)) add(c.rightTable, r.right_key);
      if (right.has(r.right_key)) add(c.leftTable, r.left_key);
    }
  }
  return out;
}

/** An inventory row as the API returns it (times as ISO strings; `month` null: overall). */
export type InventoryRow = {
  series_key: string;
  month: string | null;
  rows: number;
  first_value_time: string | null;
  last_value_time: string | null;
  first_reference_time: string | null;
  last_reference_time: string | null;
  members: number | null;
};

export type GageDataset = {
  name: string;
  role: string;
  /** Its series at the gage (usually one). */
  seriesKeys: string[];
  rows: number;
  firstValueTime: string | null;
  lastValueTime: string | null;
  firstReferenceTime: string | null;
  lastReferenceTime: string | null;
  members: number | null;
  /** Rows per month (`2025-03`), in order. */
  partitions: { partition: string; rows: number }[];
};

const earliest = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
const latest = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

/** One dataset's inventory rows at the gage, summed over its series; null if none. */
export function summarize(
  dataset: { name: string; role: string },
  rows: InventoryRow[]
): GageDataset | null {
  const overall = rows.filter((r) => r.month === null);
  if (!overall.length) return null;
  const months = new Map<string, number>();
  for (const r of rows) {
    if (r.month === null) continue;
    const label = r.month.slice(0, 7);
    months.set(label, (months.get(label) ?? 0) + Number(r.rows));
  }
  const out: GageDataset = {
    name: dataset.name,
    role: dataset.role,
    seriesKeys: [...new Set(overall.map((r) => r.series_key))].sort(),
    rows: 0,
    firstValueTime: null,
    lastValueTime: null,
    firstReferenceTime: null,
    lastReferenceTime: null,
    members: null,
    partitions: [...months.keys()].sort().map((partition) => ({
      partition,
      rows: months.get(partition)!,
    })),
  };
  for (const r of overall) {
    out.rows += Number(r.rows);
    out.firstValueTime = earliest(out.firstValueTime, r.first_value_time);
    out.lastValueTime = latest(out.lastValueTime, r.last_value_time);
    out.firstReferenceTime = earliest(out.firstReferenceTime, r.first_reference_time);
    out.lastReferenceTime = latest(out.lastReferenceTime, r.last_reference_time);
    if (r.members !== null) out.members = Math.max(out.members ?? 0, Number(r.members));
  }
  return out;
}
