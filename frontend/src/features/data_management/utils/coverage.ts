/**
 * A dataset's rows per partition as heatmap cells: one cell per month (`2025-03`) or
 * year (`2025`) from its first partition to its last, empty where it has none, each
 * colored by rows per day so month and year partitions share a scale.
 */

export type CoverageCells = {
  /** Cell edges (ISO dates, UTC): one more than the cells. */
  edges: string[];
  /** Rows per day in each cell; null where there are none. */
  rowsPerDay: (number | null)[];
  /** Rows in each cell (0 where none). */
  rows: number[];
};

const DAY_MS = 86_400_000;

/** Where a partition starts, as [year, month (0-11)], and whether it's a year. */
function start(partition: string): { year: number; month: number; yearly: boolean } {
  const [year, month] = partition.split('-').map(Number);
  return month ? { year, month: month - 1, yearly: false } : { year, month: 0, yearly: true };
}

const utc = (year: number, month: number) => new Date(Date.UTC(year, month, 1));
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function coverageCells(partitions: { partition: string; rows: number }[]): CoverageCells {
  if (!partitions.length) return { edges: [], rowsPerDay: [], rows: [] };
  const yearly = start(partitions[0].partition).yearly;
  const step = yearly ? 12 : 1;
  const byStart = new Map(
    partitions.map((p) => {
      const s = start(p.partition);
      return [s.year * 12 + s.month, p.rows] as const;
    })
  );
  const months = [...byStart.keys()];
  const first = Math.min(...months);
  const last = Math.max(...months);
  const edges: string[] = [];
  const rowsPerDay: (number | null)[] = [];
  const rows: number[] = [];
  for (let m = first; m <= last; m += step) {
    const from = utc(Math.floor(m / 12), m % 12);
    const to = utc(Math.floor((m + step) / 12), (m + step) % 12);
    const n = byStart.get(m) ?? 0;
    edges.push(iso(from));
    rows.push(n);
    rowsPerDay.push(n ? n / ((to.getTime() - from.getTime()) / DAY_MS) : null);
  }
  edges.push(iso(utc(Math.floor((last + step) / 12), (last + step) % 12)));
  return { edges, rowsPerDay, rows };
}
