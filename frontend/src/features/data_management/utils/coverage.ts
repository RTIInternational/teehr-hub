/**
 * Datasets' rows per partition as one heatmap grid: a row per dataset, a column per
 * month from the earliest partition (or `from`, whichever is later) to the latest, each
 * cell colored by rows per day.
 * A year partition (`2025`) fills its twelve months with the year's rate, so month
 * and year partitions share the grid and the scale. Empty where a dataset has none.
 *
 * One heatmap, not one per dataset: Plotly can't draw a one-row heatmap on a category
 * axis that has other categories.
 */

type Partition = { partition: string; rows: number };

export type CoverageGrid = {
  /** Column edges (ISO dates, UTC): one more than the columns. */
  edges: string[];
  /** One row per dataset, in the order given. */
  names: string[];
  /** Rows per day, per dataset and month; null where there are none. */
  rowsPerDay: (number | null)[][];
  /** Each cell's partition and rows (hover text); empty where none. */
  labels: string[][];
};

const DAY_MS = 86_400_000;

const utc = (month: number) => new Date(Date.UTC(Math.floor(month / 12), month % 12, 1));
const iso = (month: number) => utc(month).toISOString().slice(0, 10);
const days = (from: number, to: number) => (utc(to).getTime() - utc(from).getTime()) / DAY_MS;

/** A partition's first month (months since year 0) and its length in months. */
function span(partition: string): [number, number] {
  const [year, month] = partition.split('-').map(Number);
  return month ? [year * 12 + month - 1, 1] : [year * 12, 12];
}

/** A dataset's cells by month: rows per day and the hover label. */
function cells(partitions: Partition[]): Map<number, { rate: number; label: string }> {
  const out = new Map<number, { rate: number; label: string }>();
  for (const { partition, rows } of partitions) {
    if (!rows) continue;
    const [first, length] = span(partition);
    const rate = rows / days(first, first + length);
    const label = `${partition}: ${rows.toLocaleString()} rows`;
    for (let m = first; m < first + length; m++) out.set(m, { rate, label });
  }
  return out;
}

/** The grid's earliest month by default: earlier data is sparse and rarely of interest. */
export const COVERAGE_FROM = '1980-01';

export function coverageGrid(
  datasets: { name: string; partitions: Partition[] }[],
  from: string = COVERAGE_FROM
): CoverageGrid {
  const [start] = span(from);
  const byDataset = datasets.map((d) => cells(d.partitions));
  const months = byDataset.flatMap((c) => [...c.keys()]).filter((m) => m >= start);
  const names = datasets.map((d) => d.name);
  if (!months.length) return { edges: [], names, rowsPerDay: [], labels: [] };
  const first = Math.min(...months);
  const last = Math.max(...months);
  const columns = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  return {
    edges: [...columns, last + 1].map(iso),
    names,
    rowsPerDay: byDataset.map((c) => columns.map((m) => c.get(m)?.rate ?? null)),
    labels: byDataset.map((c) => columns.map((m) => c.get(m)?.label ?? '')),
  };
}
