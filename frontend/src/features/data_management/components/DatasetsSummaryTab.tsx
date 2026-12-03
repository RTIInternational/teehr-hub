/**
 * DatasetsSummaryTab: what each public timeseries dataset holds, from its table's
 * metadata (no data is scanned): a coverage chart (rows per month, or year, per
 * dataset) over a sortable table of each dataset's rows, series, time ranges and when
 * it last changed. Clicking a row or a chart row selects that dataset in both.
 *
 * Series are counted per series table: datasets that share one (the NWM
 * configurations) show the shared count. Per-dataset locations wait for a series
 * inventory.
 */
import { useCallback, useMemo, useState } from 'react';
import { Alert, Spinner } from 'react-bootstrap';

import DashboardPanel from '@/shared/components/DashboardPanel';
import SharedDataTable from '@/shared/components/SharedDataTable';
import { useSortableTable } from '@/shared/hooks/useSortableTable';

import { useDatasetCatalog, type DatasetRow } from '../queries/datasets';
import DatasetCoverageChart from './DatasetCoverageChart';

type Column = { key: keyof DatasetRow; label: string; numeric?: boolean; time?: boolean };

const COLUMNS: Column[] = [
  { key: 'name', label: 'Dataset' },
  { key: 'role', label: 'Role' },
  { key: 'variable', label: 'Variable' },
  { key: 'unit', label: 'Unit' },
  { key: 'series', label: '# Series', numeric: true },
  { key: 'rows', label: '# Rows', numeric: true },
  { key: 'firstValueTime', label: 'Value Time Min', time: true },
  { key: 'lastValueTime', label: 'Value Time Max', time: true },
  { key: 'firstReferenceTime', label: 'Reference Time Min', time: true },
  { key: 'lastReferenceTime', label: 'Reference Time Max', time: true },
  { key: 'updatedAt', label: 'Updated', time: true },
  { key: 'description', label: 'Description' },
];

/** `2025-03-01 06:00` (UTC), or — when there's none. */
const when = (value: unknown) =>
  typeof value === 'string' ? value.replace('T', ' ').slice(0, 16) : '—';

const sortValue = (row: DatasetRow, key: string): string | number => {
  const value = row[key as keyof DatasetRow];
  if (typeof value === 'number') return value;
  return typeof value === 'string' ? value.toLowerCase() : '';
};

const display = (row: DatasetRow, column: Column): string => {
  const value = row[column.key];
  if (column.time) return when(value);
  if (column.key === 'series') {
    if (value == null) return '—';
    return `${(value as number).toLocaleString()}${row.sharedWith.length ? ' (shared)' : ''}`;
  }
  if (typeof value === 'number') return value.toLocaleString();
  return typeof value === 'string' && value !== '' ? value : '—';
};

const title = (row: DatasetRow, column: Column): string =>
  column.key === 'series' && row.sharedWith.length
    ? `Series table ${row.seriesTable}, shared with ${row.sharedWith.join(', ')}`
    : display(row, column);

const DatasetsSummaryTab = () => {
  const catalog = useDatasetCatalog();
  const rows = useMemo(() => catalog.data ?? [], [catalog.data]);
  const [selected, setSelected] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');

  const { sortedRows, handleSort, SortIcon } = useSortableTable(rows, 'name', sortValue as never);

  const filteredRows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return q ? sortedRows.filter((r) => r.name.toLowerCase().includes(q)) : sortedRows;
  }, [sortedRows, filterText]);

  const toggle = useCallback(
    (name: string) => setSelected((current) => (current === name ? null : name)),
    []
  );

  const status = catalog.isLoading ? (
    <div className="d-flex align-items-center justify-content-center h-100">
      <Spinner animation="border" variant="primary">
        <span className="visually-hidden">Loading datasets…</span>
      </Spinner>
    </div>
  ) : catalog.error ? (
    <Alert variant="danger" className="m-3 mb-0">
      <i className="bi bi-exclamation-triangle-fill me-2" />
      Couldn't load the datasets: {catalog.error.message}
    </Alert>
  ) : !rows.length ? (
    <div className="d-flex align-items-center justify-content-center h-100 text-muted">
      <span>No datasets.</span>
    </div>
  ) : null;

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 12 }}
    >
      <div style={{ flex: '1 1 0', minHeight: 0 }}>
        <DashboardPanel bodyStyle={{ padding: 0, position: 'relative' }}>
          {status ?? (
            <DatasetCoverageChart datasets={filteredRows} selected={selected} onSelect={toggle} />
          )}
        </DashboardPanel>
      </div>

      <div style={{ flex: '1.3 1 0', minHeight: 0 }}>
        <DashboardPanel
          header={
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#495057' }}>Filter:</span>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Dataset name…"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                style={{ width: 220 }}
              />
              {filterText && (
                <button
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => setFilterText('')}
                  style={{ fontSize: '0.8rem' }}
                >
                  Clear
                </button>
              )}
              {rows.length > 0 && (
                <span className="text-muted ms-auto" style={{ fontSize: '0.78rem' }}>
                  {filteredRows.length} / {rows.length} datasets · times UTC
                </span>
              )}
            </div>
          }
          bodyStyle={{ padding: 0 }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
            {status ?? (
              <SharedDataTable
                headers={COLUMNS}
                rows={filteredRows}
                getHeaderKey={(column) => column.key}
                renderHeaderCell={(column) => (
                  <>
                    {column.label}
                    <SortIcon colKey={column.key} />
                  </>
                )}
                getHeaderProps={(column) => ({
                  onClick: () => handleSort(column.key),
                  style: {
                    whiteSpace: 'nowrap',
                    verticalAlign: 'middle',
                    cursor: 'pointer',
                    userSelect: 'none',
                    textAlign: column.numeric ? 'right' : undefined,
                  },
                  title: `Sort by ${column.label}`,
                })}
                getRowProps={(row) => {
                  const isSelected = row.name === selected;
                  return {
                    onClick: () => toggle(row.name),
                    style: { cursor: 'pointer', background: isSelected ? '#cfe2ff' : undefined },
                    className: isSelected ? 'table-primary' : '',
                  };
                }}
                renderCell={(row, column) =>
                  column.key === 'name' && row.name === selected ? (
                    <strong>{row.name}</strong>
                  ) : (
                    display(row, column)
                  )
                }
                getCellProps={(row, column) => ({
                  style: {
                    verticalAlign: 'middle',
                    maxWidth: 260,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    textAlign: column.numeric ? 'right' : undefined,
                  },
                  title: title(row, column),
                })}
              />
            )}
          </div>
        </DashboardPanel>
      </div>
    </div>
  );
};

export default DatasetsSummaryTab;
