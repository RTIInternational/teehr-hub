/**
 * LocationsSummaryTab: the USGS gages and what the public datasets hold at each.
 *
 * - The gage table: the public `usgs_gages` layer, with columns to add from its
 *   attributes, sorted and filtered here.
 * - Clicking a gage shows it on the map, and its datasets: those with series at the gage
 *   or crosswalked to it (e.g. NWM at its reach), from their series inventories (rows,
 *   first and last times, members), and when each has data, month by month.
 */
import type { FeatureCollection, Point } from 'geojson';
import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { Spinner, Alert } from 'react-bootstrap';

import {
  useGageColumns,
  useGageDatasets,
  useGages,
} from '@/features/data_management/queries/gages';
import type { GageDataset } from '@/features/data_management/utils/gageInventory';
import DashboardPanel from '@/shared/components/DashboardPanel';
import SharedDataTable from '@/shared/components/SharedDataTable';
import { useSortableTable, type SortValueGetter } from '@/shared/hooks/useSortableTable';
import { formatUnknownValueForDisplay } from '@/shared/utils/formatters';
import type { Row } from '@/shared/v1';

import DatasetCoverageChart from './DatasetCoverageChart';
import SimpleMapPanel, { type PopupFeatureProps } from './SimpleMapPanel';

// ── Helpers ────────────────────────────────────────────────────────────────

// Returns a raw sortable value for a column key
const sortValue: SortValueGetter = (row, key) => {
  const value: unknown = row[key];

  if (value == null) return '';
  if (typeof value === 'number') return value;

  const stringValue = formatUnknownValueForDisplay(value).trim();
  if (stringValue === '') return '';

  const numericValue = Number(stringValue);
  if (!Number.isNaN(numericValue)) return numericValue;

  return stringValue.toLowerCase();
};

const text = (value: unknown) => formatUnknownValueForDisplay(value, { nullishText: '—' });

/** An ISO time to the minute, UTC (`2025-03-01 06:00`). */
const time = (value: string | null) => (value ? value.slice(0, 16).replace('T', ' ') : '—');

// Default columns always shown
const DEFAULT_COLUMNS = [
  { key: 'location_key', label: 'Location ID' },
  { key: 'name', label: 'Name' },
  { key: 'state_name', label: 'State' },
  { key: 'drainage_area_km2', label: 'Drainage Area (km²)' },
  { key: 'slope_mean_percent', label: 'Mean Slope (%)' },
  { key: 'rfc', label: 'RFC' },
];

type DatasetColumn = { key: string; label: string; value: (d: GageDataset) => string | number };

const DATASET_COLUMNS: DatasetColumn[] = [
  { key: 'name', label: 'Dataset', value: (d) => d.name },
  { key: 'role', label: 'Role', value: (d) => d.role },
  { key: 'series', label: 'Series', value: (d) => d.seriesKeys.join(', ') },
  { key: 'rows', label: 'Rows', value: (d) => d.rows },
  { key: 'firstValueTime', label: 'First value', value: (d) => time(d.firstValueTime) },
  { key: 'lastValueTime', label: 'Last value', value: (d) => time(d.lastValueTime) },
  { key: 'lastReferenceTime', label: 'Last issued', value: (d) => time(d.lastReferenceTime) },
  { key: 'members', label: 'Members', value: (d) => d.members ?? '—' },
];

const datasetSortValue = (d: GageDataset, key: string) => {
  const column = DATASET_COLUMNS.find((c) => c.key === key);
  const value = column ? column.value(d) : '';
  return typeof value === 'number' ? value : value.toLowerCase();
};

const VIEWS = [
  { id: 'chart', label: 'Coverage' },
  { id: 'table', label: 'Table' },
] as const;

// Popup content for map hover
const makePopupHTML = (props: PopupFeatureProps) => {
  return `
    <div style="padding:6px 10px;font-size:0.83rem;line-height:1.5;max-height:260px;overflow-y:auto;">
      <div style="font-weight:600;margin-bottom:2px;">${props.name || '—'}</div>
      <div><strong>ID:</strong> ${props.location_id || '—'}</div>
    </div>
  `;
};

const centered = (children: React.ReactNode) => (
  <div className="d-flex align-items-center justify-content-center flex-grow-1 text-muted">
    <div className="text-center">{children}</div>
  </div>
);

// ── Component ──────────────────────────────────────────────────────────────
const LocationsSummaryTab = ({ isActive = true }) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDataset, setSelectedDataset] = useState<string | null>(null);
  const [view, setView] = useState<'chart' | 'table'>('chart');

  const [activeColumns, setActiveColumns] = useState(DEFAULT_COLUMNS);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [checkedKeys, setCheckedKeys] = useState(new Set());
  const [filterColumn, setFilterColumn] = useState('');
  const [filterText, setFilterText] = useState('');
  const [pickerMenuStyle, setPickerMenuStyle] = useState({});
  const pickerRef = useRef<HTMLDivElement>(null);

  const layerColumns = useGageColumns();
  const columnOptions = useMemo(() => {
    const defaultKeys = new Set(DEFAULT_COLUMNS.map((c) => c.key));
    return {
      data: (layerColumns.data ?? [])
        .filter((c) => !defaultKeys.has(c.key))
        .sort((a, b) => a.label.localeCompare(b.label)),
    };
  }, [layerColumns.data]);

  const gages = useGages(activeColumns.map((c) => c.key));
  const gageDatasets = useGageDatasets(selectedId);

  const selectedGage = useMemo(
    () => gages.data?.find((row) => row.location_key === selectedId) ?? null,
    [gages.data, selectedId]
  );

  const point = useMemo<FeatureCollection<Point> | null>(() => {
    if (!selectedGage) return null;
    const [x, y] = [Number(selectedGage.bbox_xmin), Number(selectedGage.bbox_ymin)];
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [x, y] },
          properties: { location_id: selectedGage.location_key, name: selectedGage.name },
        },
      ],
    };
  }, [selectedGage]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (pickerRef.current && e.target instanceof Node && !pickerRef.current.contains(e.target))
        setPickerOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (!pickerOpen || !pickerRef.current) {
      return;
    }

    const updatePickerMenuStyle = () => {
      if (!pickerRef.current) return;
      const rect = pickerRef.current.getBoundingClientRect();
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
      const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
      const menuWidth = Math.min(340, Math.max(280, viewportWidth - 24));
      const spaceBelow = viewportHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const keepOpeningDownward = viewportWidth < 1400 || viewportHeight < 900;
      const openUpward = !keepOpeningDownward && spaceBelow < 260 && spaceAbove > spaceBelow;
      const availableHeight = openUpward ? spaceAbove : spaceBelow;

      setPickerMenuStyle({
        top: openUpward ? 'auto' : '100%',
        bottom: openUpward ? '100%' : 'auto',
        marginTop: openUpward ? 0 : 2,
        marginBottom: openUpward ? 2 : 0,
        width: `${menuWidth}px`,
        maxHeight: `${Math.max(180, Math.min(availableHeight, keepOpeningDownward ? 240 : 360))}px`,
        maxWidth: `calc(100vw - 24px)`,
      });
    };

    updatePickerMenuStyle();
    window.addEventListener('resize', updatePickerMenuStyle);
    window.addEventListener('scroll', updatePickerMenuStyle, true);

    return () => {
      window.removeEventListener('resize', updatePickerMenuStyle);
      window.removeEventListener('scroll', updatePickerMenuStyle, true);
    };
  }, [pickerOpen]);

  const toggleCheck = (key: string) =>
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const handleAddToTable = () => {
    if (checkedKeys.size === 0 || !columnOptions.data) return;
    const toAdd = columnOptions.data.filter(
      (c) => checkedKeys.has(c.key) && !activeColumns.find((a) => a.key === c.key)
    );
    if (toAdd.length === 0) {
      setPickerOpen(false);
      return;
    }
    const newColumns = [...activeColumns, ...toAdd];
    setActiveColumns(newColumns);
    setCheckedKeys(new Set());
    setPickerOpen(false);
  };

  const handleRemoveColumn = (key: string) => {
    setActiveColumns((prev) => prev.filter((c) => c.key !== key));
  };

  const addedOptionalKeys = new Set(activeColumns.map((c) => c.key));
  const { sortedRows, handleSort, SortIcon } = useSortableTable(
    gages.data ?? [],
    'location_key',
    sortValue
  );
  const {
    sortedRows: sortedDatasets,
    handleSort: handleDatasetSort,
    SortIcon: DatasetSortIcon,
  } = useSortableTable(
    (gageDatasets.data ?? []) as unknown as Record<string, unknown>[],
    'name',
    datasetSortValue as unknown as SortValueGetter
  );
  const datasets = sortedDatasets as unknown as GageDataset[];

  const filteredRows = useMemo(() => {
    if (!filterText.trim()) return sortedRows;
    const q = filterText.trim().toLowerCase();
    if (filterColumn) {
      return sortedRows.filter((row) =>
        formatUnknownValueForDisplay(row[filterColumn]).toLowerCase().includes(q)
      );
    }
    return sortedRows.filter((row) =>
      activeColumns.some((col) =>
        formatUnknownValueForDisplay(row[col.key]).toLowerCase().includes(q)
      )
    );
  }, [sortedRows, filterText, filterColumn, activeColumns]);

  const hasActiveFilter = !!filterText;

  const handleRowClick = useCallback((row: Row) => {
    const id = String(row.location_key);
    setSelectedDataset(null);
    setSelectedId((current) => (current === id ? null : id));
  }, []);

  const toggleDataset = useCallback(
    (name: string) => setSelectedDataset((current) => (current === name ? null : name)),
    []
  );

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        gap: '12px',
      }}
    >
      <div style={{ flex: '1 1 0', minHeight: 0, display: 'flex', gap: '12px' }}>
        <div style={{ flex: '0 0 30%', minWidth: 0, minHeight: 0, position: 'relative' }}>
          <DashboardPanel bodyStyle={{ padding: 0, position: 'relative' }}>
            <SimpleMapPanel locations={point} getPopupHTML={makePopupHTML} isActive={isActive} />
            {!selectedId && (
              <div
                className="position-absolute top-50 start-50 translate-middle text-center text-muted"
                style={{
                  zIndex: 5,
                  pointerEvents: 'none',
                  background: 'rgba(255,255,255,0.7)',
                  borderRadius: 6,
                  padding: '6px 12px',
                }}
              >
                <small>Click a gage below to view it on the map</small>
              </div>
            )}
          </DashboardPanel>
        </div>

        <div style={{ flex: '1 1 0', minWidth: 0, minHeight: 0 }}>
          <DashboardPanel
            header={
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                  <strong style={{ fontSize: '0.9rem' }}>Datasets at this gage</strong>
                  <div style={{ fontSize: '0.78rem', color: '#6c757d', lineHeight: 1.3 }}>
                    {selectedGage ? (
                      <>
                        <span>{text(selectedGage.name)}</span>
                        <span className="mx-1">•</span>
                        <span>{text(selectedGage.location_key)}</span>
                      </>
                    ) : (
                      'Select a gage from the table below.'
                    )}
                  </div>
                </div>
                <ul className="nav nav-pills ms-auto" style={{ flexWrap: 'nowrap' }}>
                  {VIEWS.map((v) => (
                    <li key={v.id} className="nav-item">
                      <button
                        type="button"
                        className={`nav-link${view === v.id ? ' active' : ''}`}
                        onClick={() => setView(v.id)}
                        style={{ fontSize: '0.8rem', padding: '3px 10px' }}
                      >
                        {v.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            }
            bodyStyle={{ padding: 0 }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
              {!selectedId ? (
                centered(
                  <>
                    <div style={{ fontSize: '3rem' }}>📍</div>
                    <h5>Select a Gage</h5>
                    <p>Click a gage below to see which datasets have data there, and when.</p>
                  </>
                )
              ) : gageDatasets.isLoading ? (
                centered(
                  <>
                    <Spinner animation="border" variant="primary" />
                    <div className="mt-2 small">Loading datasets...</div>
                  </>
                )
              ) : gageDatasets.error ? (
                <Alert variant="danger" className="m-3">
                  <i className="bi bi-exclamation-triangle-fill me-2" />
                  {gageDatasets.error.message}
                </Alert>
              ) : datasets.length === 0 ? (
                centered(
                  <>
                    <div style={{ fontSize: '2rem' }}>🗂️</div>
                    <h6 className="mb-1">No Data</h6>
                    <p className="small mb-0">No public dataset has data at this gage.</p>
                  </>
                )
              ) : view === 'table' ? (
                <SharedDataTable
                  headers={DATASET_COLUMNS}
                  rows={datasets}
                  wrapperStyle={{ flex: '1 1 0', minHeight: 0, overflowY: 'auto' }}
                  tableClassName="table table-sm table-bordered table-hover mb-0"
                  tableStyle={{ fontSize: '0.82rem' }}
                  getHeaderKey={(column) => column.key}
                  renderHeaderCell={(column) => (
                    <>
                      {column.label}
                      <DatasetSortIcon colKey={column.key} />
                    </>
                  )}
                  getHeaderProps={(column) => ({
                    onClick: () => handleDatasetSort(column.key),
                    style: {
                      whiteSpace: 'nowrap',
                      verticalAlign: 'middle',
                      cursor: 'pointer',
                      userSelect: 'none',
                    },
                    title: `Sort by ${column.label}`,
                  })}
                  getRowKey={(d) => d.name}
                  getRowProps={(d) => ({
                    onClick: () => toggleDataset(d.name),
                    style: { cursor: 'pointer' },
                    className: selectedDataset === d.name ? 'table-primary' : '',
                  })}
                  renderCell={(d, column) => {
                    const value = column.value(d);
                    return typeof value === 'number' ? value.toLocaleString() : value;
                  }}
                  getCellProps={(d, column) => ({
                    style: { whiteSpace: 'nowrap' },
                    title: String(column.value(d)),
                  })}
                />
              ) : (
                <div style={{ flex: '1 1 0', minHeight: 0, padding: '4px 8px' }}>
                  <DatasetCoverageChart
                    datasets={datasets}
                    selected={selectedDataset}
                    onSelect={toggleDataset}
                  />
                </div>
              )}
            </div>
          </DashboardPanel>
        </div>
      </div>

      <div style={{ flex: '1 1 0', minHeight: 0 }}>
        <DashboardPanel
          header={
            <div
              ref={pickerRef}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                position: 'relative',
              }}
            >
              <button
                className="btn btn-sm btn-outline-secondary"
                style={{ fontSize: '0.8rem' }}
                onClick={() => setPickerOpen((o) => !o)}
              >
                <i className="bi bi-columns-gap me-1" />
                Add columns {pickerOpen ? '▲' : '▼'}
              </button>
              {activeColumns
                .filter((c) => !DEFAULT_COLUMNS.find((d) => d.key === c.key))
                .map((c) => (
                  <span
                    key={c.key}
                    className="badge bg-primary d-flex align-items-center"
                    style={{ fontSize: '0.75rem', gap: 4 }}
                  >
                    {c.label}
                    <button
                      type="button"
                      className="btn-close btn-close-white"
                      style={{ fontSize: '0.6rem' }}
                      onClick={() => handleRemoveColumn(c.key)}
                      aria-label={`Remove ${c.label}`}
                    />
                  </span>
                ))}

              {pickerOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    zIndex: 1050,
                    background: '#fff',
                    border: '1px solid #dee2e6',
                    borderRadius: 6,
                    boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
                    width: 'min(340px, calc(100vw - 24px))',
                    maxHeight: 'min(360px, calc(100dvh - 24px))',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    ...pickerMenuStyle,
                  }}
                >
                  <div
                    style={{
                      padding: '6px 10px',
                      borderBottom: '1px solid #dee2e6',
                      fontWeight: 600,
                      fontSize: '0.82rem',
                    }}
                  >
                    Select columns to add
                  </div>
                  <div
                    style={{ overflowY: 'auto', flex: '1 1 auto', minHeight: 0, padding: '4px 0' }}
                  >
                    {columnOptions.data &&
                      columnOptions.data.map((c) => {
                        const alreadyAdded = addedOptionalKeys.has(c.key);
                        return (
                          <label
                            key={c.key}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '3px 12px',
                              fontSize: '0.82rem',
                              cursor: alreadyAdded ? 'default' : 'pointer',
                              color: alreadyAdded ? '#aaa' : 'inherit',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={alreadyAdded || checkedKeys.has(c.key)}
                              disabled={alreadyAdded}
                              onChange={() => toggleCheck(c.key)}
                            />
                            {c.label}
                            {alreadyAdded && (
                              <span style={{ fontSize: '0.72rem', color: '#aaa' }}>(added)</span>
                            )}
                          </label>
                        );
                      })}
                  </div>
                  <div
                    style={{
                      padding: '6px 10px',
                      borderTop: '1px solid #dee2e6',
                      display: 'flex',
                      justifyContent: 'flex-end',
                      gap: 6,
                      flexWrap: 'wrap',
                    }}
                  >
                    <button
                      className="btn btn-sm btn-outline-secondary"
                      onClick={() => {
                        setCheckedKeys(new Set());
                        setPickerOpen(false);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={handleAddToTable}
                      disabled={checkedKeys.size === 0}
                    >
                      Add to table
                    </button>
                  </div>
                </div>
              )}

              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#495057' }}>Filter:</span>
              <select
                className="form-select form-select-sm"
                value={filterColumn}
                onChange={(e) => {
                  setFilterColumn(e.target.value);
                  setFilterText('');
                }}
                style={{ width: 160 }}
              >
                <option value="">— All columns —</option>
                {activeColumns.map((col) => (
                  <option key={col.key} value={col.key}>
                    {col.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder={
                  filterColumn
                    ? `Filter by ${activeColumns.find((c) => c.key === filterColumn)?.label ?? filterColumn}…`
                    : 'Search all columns…'
                }
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                style={{ width: 220 }}
              />
              {hasActiveFilter && (
                <button
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => {
                    setFilterText('');
                    setFilterColumn('');
                  }}
                  style={{ fontSize: '0.8rem' }}
                >
                  Clear
                </button>
              )}
              {gages.data && gages.data.length > 0 && (
                <span className="text-muted ms-auto" style={{ fontSize: '0.78rem' }}>
                  {filteredRows.length} / {gages.data.length} rows
                </span>
              )}
            </div>
          }
          bodyStyle={{ padding: 0 }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
            {gages.isLoading && (
              <div className="d-flex align-items-center justify-content-center h-100">
                <Spinner animation="border" variant="primary">
                  <span className="visually-hidden">Loading locations…</span>
                </Spinner>
              </div>
            )}

            {gages.error && (
              <Alert variant="danger" className="m-3 mb-0">
                <i className="bi bi-exclamation-triangle-fill me-2" />
                {gages.error.message}
              </Alert>
            )}

            {!gages.isLoading && !gages.error && (!gages.data || gages.data.length === 0) && (
              <div className="d-flex align-items-center justify-content-center h-100 text-muted">
                <span>No gages available.</span>
              </div>
            )}

            {!gages.isLoading && !gages.error && gages.data && gages.data.length > 0 && (
              <SharedDataTable
                headers={activeColumns}
                rows={filteredRows}
                wrapperStyle={{ overflowX: 'auto', overflowY: 'auto', flex: 1 }}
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
                  },
                  title: `Sort by ${column.label}`,
                })}
                getRowProps={(row) => ({
                  onClick: () => handleRowClick(row),
                  style: { cursor: 'pointer' },
                  className: selectedId === row.location_key ? 'table-primary' : '',
                })}
                renderCell={(row, column) => text(row[column.key])}
                getCellProps={(row, column) => {
                  const value = text(row[column.key]);
                  return {
                    style: {
                      verticalAlign: 'middle',
                      maxWidth: 280,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    },
                    title: value,
                  };
                }}
              />
            )}
          </div>
        </DashboardPanel>
      </div>
    </div>
  );
};

export default LocationsSummaryTab;
