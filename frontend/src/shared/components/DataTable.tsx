/**
 * A table of records with sortable columns, following common data-table practice:
 * text left and numbers right (tabular figures), room around cells and a wider gutter
 * at the edges, light row dividers rather than a grid, a sticky header, and sorting by
 * a header's button (announced with `aria-sort`).
 *
 * @example
 * <DataTable
 *   rows={runs}
 *   rowKey={(r) => r.id}
 *   initialSort={{ key: 'created_at', dir: 'desc' }}
 *   columns={[
 *     { key: 'evaluation', label: 'Evaluation' },
 *     { key: 'rows', label: 'Rows', align: 'end', render: (r) => r.rows.toLocaleString() },
 *   ]}
 * />
 */

import { useMemo, useState } from 'react';

import { formatUnknownValueForDisplay } from '@/shared/utils/formatters';

import './DataTable.css';

export type SortValue = string | number | boolean | null | undefined;

export interface Column<T> {
  key: string;
  label: React.ReactNode;
  /** The cell (default: the row's value at `key`, formatted). */
  render?: (row: T) => React.ReactNode;
  /** What sorting compares (default: the row's value at `key`); `false`: not sortable. */
  sortValue?: ((row: T) => SortValue) | false;
  /** `end` for numbers. */
  align?: 'start' | 'end';
  /** Let the cell's text wrap (default: one line, cut short with its full text on hover). */
  wrap?: boolean;
  /** A cap on the column's width, e.g. 320. */
  maxWidth?: number;
}

export type SortDir = 'asc' | 'desc';
export interface Sort {
  key: string;
  dir: SortDir;
}

interface Props<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => React.Key;
  /** The order before any header is clicked (default: as given). */
  initialSort?: Sort;
  /** No sorting at all: rows stay in the order given (e.g. pages read in the API's order). */
  sortable?: boolean;
  /** Shown instead of the table when there are no rows. */
  empty?: React.ReactNode;
  /** Scroll within this height (the header stays put). */
  maxHeight?: number | string;
  rowClassName?: (row: T) => string | undefined;
  className?: string;
}

const valueAt = (row: unknown, key: string): unknown =>
  row && typeof row === 'object' ? (row as Record<string, unknown>)[key] : undefined;

const asSortValue = (v: unknown): SortValue =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v == null
    ? v
    : JSON.stringify(v);

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Compare two sort values: empty last whichever the direction, numbers as numbers. */
export function compareValues(a: SortValue, b: SortValue, dir: SortDir): number {
  const emptyA = a === null || a === undefined || a === '';
  const emptyB = b === null || b === undefined || b === '';
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
  const order =
    typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b));
  return dir === 'asc' ? order : -order;
}

export default function DataTable<T>({
  columns,
  rows,
  rowKey,
  initialSort,
  sortable = true,
  empty = null,
  maxHeight,
  rowClassName,
  className = '',
}: Props<T>) {
  const [sort, setSort] = useState<Sort | null>(initialSort ?? null);

  const sorted = useMemo(() => {
    const column = sort && columns.find((c) => c.key === sort.key);
    if (!sortable || !sort || !column || column.sortValue === false) return rows;
    const of = column.sortValue ?? ((row: T) => asSortValue(valueAt(row, column.key)));
    return rows
      .map((row, i) => ({ row, i, v: of(row) }))
      .sort((x, y) => compareValues(x.v, y.v, sort.dir) || x.i - y.i)
      .map((x) => x.row);
  }, [rows, columns, sort, sortable]);

  if (!rows.length && empty !== null) return <>{empty}</>;

  const toggle = (key: string) =>
    setSort((s) =>
      s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }
    );

  return (
    <div className={`data-table-wrap ${className}`} style={{ maxHeight }}>
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((c) => {
              const canSort = sortable && c.sortValue !== false;
              const active = sort?.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  className={c.align === 'end' ? 'is-end' : undefined}
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  style={{ maxWidth: c.maxWidth }}
                >
                  {canSort ? (
                    <button type="button" className="data-table-sort" onClick={() => toggle(c.key)}>
                      {c.label}
                      <i
                        aria-hidden="true"
                        className={`bi ${
                          active
                            ? sort.dir === 'asc'
                              ? 'bi-arrow-up'
                              : 'bi-arrow-down'
                            : 'bi-arrow-down-up data-table-sort-idle'
                        }`}
                      />
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, i) => (
            <tr key={rowKey(row, i)} className={rowClassName?.(row)}>
              {columns.map((c) => {
                const content = c.render
                  ? c.render(row)
                  : formatUnknownValueForDisplay(valueAt(row, c.key));
                const title =
                  !c.wrap && (typeof content === 'string' || typeof content === 'number')
                    ? String(content)
                    : undefined;
                return (
                  <td
                    key={c.key}
                    className={
                      [c.align === 'end' ? 'is-end' : '', c.wrap ? 'is-wrap' : '']
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    style={{ maxWidth: c.maxWidth }}
                    title={title}
                  >
                    {content}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
