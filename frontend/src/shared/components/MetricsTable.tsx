import { Duration } from 'luxon';
import Plotly from 'plotly.js-strict-dist-min';
import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { Button, ButtonGroup } from 'react-bootstrap';

import type { TableProperties } from '@/shared/api/utils';
import MultiSelectDropdown from '@/shared/components/MultiSelectDropdown';
import SharedDataTable from '@/shared/components/SharedDataTable';
import { usePreferredUnit } from '@/shared/preferences';
import { formatUnitName, formatUnknownValueForDisplay } from '@/shared/utils/formatters';
import { isFlowMetric } from '@/shared/utils/mapMetrics';
import { leadTimeLabelStart } from '@/shared/v1';

import './MetricsTable.css';

type FilteredItems = { [header: string]: string };
type Row = Array<string>;

type MetricsTableProps = {
  metrics?: { [name: string]: unknown }[];
  loading: boolean;
  error?: string | null;
  title?: string;
  emptyMessage?: string;
  showTitle?: boolean;
  tableProperties: TableProperties | null;
  viewMode: 'filters' | 'plot' | 'table';
  onViewModeChange: ((value: 'filters' | 'plot' | 'table') => void) | null;
};

const MetricsTable = ({
  metrics = [],
  loading,
  error = null,
  title = 'Metrics',
  emptyMessage = 'No metrics available for this location.',
  showTitle = true,
  tableProperties, // Contains group_by and metrics info for pivoting
  viewMode, // Allow external control
  onViewModeChange, // Callback for view mode changes
}: MetricsTableProps) => {
  const [internalViewMode, setInternalViewMode] = useState('table');
  // A flow metric's column says the unit its values were read in.
  const flowUnit = usePreferredUnit('volume_flow');
  const headerText = (header: string) =>
    isFlowMetric(header) && flowUnit ? `${header} (${formatUnitName(flowUnit)})` : header;
  const currentViewMode = onViewModeChange ? viewMode : internalViewMode;
  const setCurrentViewMode = onViewModeChange ? onViewModeChange : setInternalViewMode;

  const plotRef = useRef(null);
  const [sortConfig, setSortConfig] = useState<{
    column: number | null;
    direction: 'asc' | 'desc';
  }>({
    column: null,
    direction: 'asc',
  });
  const [filters, setFilters] = useState<Record<number, string[]>>({});
  const [userSelectedMetrics, setUserSelectedMetrics] = useState<string[] | null>(null);

  const availableMetrics = tableProperties?.metrics;
  const selectedMetrics = useMemo(() => {
    const currentMetrics = availableMetrics ?? [];

    if (userSelectedMetrics === null) {
      return currentMetrics;
    }

    const availableMetricSet = new Set(currentMetrics);
    return userSelectedMetrics.filter((metric) => availableMetricSet.has(metric));
  }, [userSelectedMetrics, availableMetrics]);

  // Function to parse duration for sorting
  const parseDurationForSort = useCallback((durationStr: string) => {
    if (!durationStr || typeof durationStr !== 'string') return 0;

    // A v1 bin label, `(0h, 6h]`: where it starts
    const start = leadTimeLabelStart(durationStr);
    if (Number.isFinite(start)) return start * 60 * 60 * 1000;

    // Handle BINSTART_BINEND format - use start time for sorting
    const duration = durationStr.includes('_') ? durationStr.split('_')[0] : durationStr;

    try {
      const dur = Duration.fromISO(duration);
      return dur.isValid ? dur.as('milliseconds') : 0;
    } catch {
      return 0;
    }
  }, []);

  // Function to format cell values based on field name and content
  const formatCellValue = useCallback((header: string, value: unknown) => {
    if (value === null || value === undefined) return 'N/A';

    // Don't format forecast_lead_time_bin - show raw values
    if (header.toLowerCase().includes('forecast_lead_time_bin')) {
      return formatUnknownValueForDisplay(value, { nullishText: 'N/A' });
    }

    // Format numbers
    if (typeof value === 'number') {
      return value.toFixed(4);
    }

    return formatUnknownValueForDisplay(value, { nullishText: 'N/A' });
  }, []);

  // Sorting function
  const handleSort = (columnIndex: number, _header: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig.column === columnIndex && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ column: columnIndex, direction });
  };

  // Clear all filters
  const clearFilters = () => {
    setFilters({});
  };

  // Memoized lead time bin field detection
  const leadTimeBinField = useMemo(() => {
    if (!tableProperties?.group_by) return null;

    return (
      tableProperties?.group_by.find((field) => {
        const lowerField = field.toLowerCase();
        return (
          lowerField.includes('forecast_lead_time_bin') ||
          lowerField.includes('lead_time_bin') ||
          lowerField.includes('leadtimebin') ||
          lowerField.includes('lead_time')
        );
      }) || null
    );
  }, [tableProperties?.group_by]);

  // Function to sort rows - memoized for performance
  const sortRows = useCallback(
    (rowsToSort: Row[], _headers: string[]) => {
      if (sortConfig.column === null || !rowsToSort.length) return rowsToSort;

      return [...rowsToSort].sort((a, b) => {
        if (!sortConfig.column) return 0;
        const aVal = a[sortConfig.column];
        const bVal = b[sortConfig.column];

        // Handle numeric values
        const aNum = parseFloat(aVal);
        const bNum = parseFloat(bVal);

        if (!isNaN(aNum) && !isNaN(bNum)) {
          return sortConfig.direction === 'asc' ? aNum - bNum : bNum - aNum;
        }

        // Handle string values with case-insensitive comparison
        const result = String(aVal).localeCompare(String(bVal));
        return sortConfig.direction === 'asc' ? result : -result;
      });
    },
    [sortConfig]
  );

  // Function to filter rows - memoized for performance
  const filterRows = useCallback(
    (rowsToFilter: Row[]) => {
      if (!rowsToFilter.length || !Object.keys(filters).length) return rowsToFilter;

      return rowsToFilter.filter((row) => {
        return Object.entries(filters).every(([columnIndex, filterValue]) => {
          if (!filterValue || (Array.isArray(filterValue) && filterValue.length === 0)) return true;

          const cellValue = String(row[parseInt(columnIndex)]);

          return filterValue.includes(cellValue);

          // Handle checkbox-based filters (arrays) - most common case
          // if (Array.isArray(filterValue)) {
          //   return filterValue.includes(cellValue);
          // }

          // Handle text-based filters (fallback)
          // return cellValue.toLowerCase().includes(filterValue.toLowerCase());
        });
      });
    },
    [filters]
  );

  // Function to pivot the data based on table properties
  const {
    headers,
    rows: rawRows,
    hasLeadTimeBin,
  } = useMemo((): { headers: string[]; rows: Row[]; hasLeadTimeBin: boolean } => {
    if (!tableProperties?.group_by || !tableProperties?.metrics || !Array.isArray(metrics)) {
      // Fallback to simple key-value pairs if no table properties
      if (Array.isArray(metrics) && metrics.length > 0) {
        // If it's already in metric_name/metric_value format (fallback)
        if (metrics[0].metric_name && metrics[0].metric_value !== undefined) {
          return {
            headers: ['Metric', 'Value'],
            rows: metrics.map((m) => [String(m.metric_name) || 'Unknown', String(m.metric_value)]),
            hasLeadTimeBin: false,
          };
        }
        // If it's raw properties, show first object's key-value pairs
        const firstItem = metrics[0];
        const entries = Object.entries(firstItem).filter(
          ([_key, value]) => value !== null && value !== undefined
        );
        return {
          headers: ['Field', 'Value'],
          rows: entries.map(([key, value]) => [key, formatCellValue(key, value)]),
          hasLeadTimeBin: false,
        };
      }
      return { headers: ['Field', 'Value'], rows: [], hasLeadTimeBin: false };
    }

    const groupByFields = tableProperties.group_by;
    const metricFields = tableProperties.metrics;
    const hasLeadTimeBin = !!leadTimeBinField;

    // Sort data by lead time bin if present
    const sortedMetrics =
      hasLeadTimeBin && leadTimeBinField
        ? [...metrics].sort((a, b) => {
            if (
              typeof a[leadTimeBinField] !== 'string' ||
              typeof b[leadTimeBinField] !== 'string'
            ) {
              return 0;
            }

            const aValue = parseDurationForSort(a[leadTimeBinField]);
            const bValue = parseDurationForSort(b[leadTimeBinField]);
            return aValue - bValue;
          })
        : [...metrics];

    // Build headers and rows efficiently
    const filteredMetricFields = metricFields.filter((field) => selectedMetrics.includes(field));
    const headers = [...groupByFields, ...filteredMetricFields];

    const rows = sortedMetrics.map((item) => {
      return headers.map((header) => formatCellValue(header, item[header]));
    });

    return { headers, rows, hasLeadTimeBin };
  }, [
    metrics,
    tableProperties,
    selectedMetrics,
    leadTimeBinField,
    parseDurationForSort,
    formatCellValue,
  ]);

  // Compute unique values for all group_by columns
  const uniqueValuesByColumn = useMemo(() => {
    if (!rawRows || rawRows.length === 0 || !tableProperties?.group_by) return {};

    const uniqueValues: { [index: number]: string[] } = {};
    const groupByLength = tableProperties?.group_by.length;

    try {
      for (let columnIndex = 0; columnIndex < groupByLength; columnIndex++) {
        const values = rawRows.map((row) => {
          const value = row && row[columnIndex] !== undefined ? row[columnIndex] : '';
          return String(value);
        });
        uniqueValues[columnIndex] = [...new Set(values)].sort();
      }
    } catch (error) {
      console.error('Error computing unique values:', error);
      return {};
    }

    return uniqueValues;
  }, [rawRows, tableProperties?.group_by]);

  // Apply filtering and sorting - optimized with proper dependencies
  const processedRows = useMemo(() => {
    if (!rawRows.length) return [];
    const filteredRows = filterRows(rawRows);
    return sortRows(filteredRows, headers);
  }, [rawRows, filterRows, sortRows, headers]);

  const hasActiveFilters = useMemo(
    () => Object.values(filters).some((f) => (Array.isArray(f) ? f.length > 0 : f)),
    [filters]
  );

  // Prepare data for plotting
  const plotData = useMemo(() => {
    if (
      !hasLeadTimeBin ||
      !tableProperties?.group_by ||
      !tableProperties?.metrics ||
      !processedRows ||
      processedRows.length === 0
    ) {
      return [];
    }

    const groupByFields = tableProperties.group_by;
    const metricFields = tableProperties.metrics;
    const leadTimeBinField = groupByFields.find(
      (field) =>
        field.toLowerCase().includes('lead_time_bin') ||
        field.toLowerCase().includes('forecast_lead_time_bin')
    );

    if (!leadTimeBinField) return [];

    const leadTimeBinIndex = headers.indexOf(leadTimeBinField);
    if (leadTimeBinIndex === -1) return [];

    // Get non-lead-time group_by columns for grouping traces
    const nonLeadTimeGroupByFields = groupByFields.filter(
      (field) =>
        !field.toLowerCase().includes('lead_time_bin') &&
        !field.toLowerCase().includes('forecast_lead_time_bin')
    );

    // Convert filtered table rows back to objects for plotting
    const filteredData = processedRows.map((row) => {
      const item: { [header: string]: string } = {};
      headers.forEach((header, index) => {
        item[header] = row[index];
      });
      return item;
    });

    // Check which non-lead-time columns have more than one unique value
    const relevantGroupByFields = nonLeadTimeGroupByFields.filter((field) => {
      const uniqueValues = new Set(filteredData.map((item) => item[field]));
      return uniqueValues.size > 1;
    });

    // Group data by relevant non-lead-time columns (only those with multiple values)
    const groupedData: { [groupKey: string]: FilteredItems[] } = {};
    filteredData.forEach((item) => {
      // Create a key from relevant group_by values only
      const groupKey =
        relevantGroupByFields.length > 0
          ? relevantGroupByFields.map((field) => `${field}: ${item[field]}`).join(', ')
          : 'All Data';

      if (!groupedData[groupKey]) {
        groupedData[groupKey] = [];
      }
      groupedData[groupKey].push(item);
    });

    // Create traces for each group and each metric
    const traces: Plotly.Data[] = [];

    Object.entries(groupedData).forEach(([groupKey, groupData]) => {
      // Sort group data by lead time bin for proper x-axis ordering
      const sortedGroupData = [...groupData].sort((a, b) => {
        const aValue = parseDurationForSort(a[leadTimeBinField]);
        const bValue = parseDurationForSort(b[leadTimeBinField]);
        return aValue - bValue;
      });

      metricFields
        .filter((metric) => selectedMetrics.includes(metric))
        .forEach((metric) => {
          // Create step plot data using bin start values only
          const stepXValues: Plotly.Datum[] = [];
          const stepYValues: Plotly.Datum[] = [];

          // Now we can use the sorted group data directly since forecast_lead_time_bin is not formatted
          sortedGroupData.forEach((item, _index) => {
            const binValue = item[leadTimeBinField]; // Raw duration like "PT6H_PT12H"
            const yValue =
              typeof item[metric] === 'string' ? parseFloat(item[metric]) : item[metric];

            let startHours = 0;

            if (binValue && binValue.includes('_')) {
              // Parse BINSTART_BINEND format - only use the start value
              const [startStr] = binValue.split('_');

              try {
                const startDuration = Duration.fromISO(startStr);
                if (startDuration.isValid) {
                  startHours = startDuration.as('hours');
                } else {
                  // Fallback to the original parsing function
                  startHours = parseDurationForSort(startStr) / (1000 * 60 * 60);
                }
              } catch (e) {
                console.warn('Error parsing bin start duration:', startStr, e);
                return;
              }
            } else {
              // Single duration - use as start time
              try {
                const duration = Duration.fromISO(binValue);
                if (duration.isValid) {
                  startHours = duration.as('hours');
                } else {
                  startHours = parseDurationForSort(binValue) / (1000 * 60 * 60);
                }
              } catch (e) {
                console.warn('Error parsing single duration:', binValue, e);
                return;
              }
            }

            // Add the data point (only start time needed for step plot)
            stepXValues.push(startHours);
            stepYValues.push(yValue);
          });

          // Create trace name combining group and metric (only for relevant columns)
          const traceName = relevantGroupByFields.length > 0 ? `${metric} (${groupKey})` : metric;

          traces.push({
            x: stepXValues,
            y: stepYValues,
            type: 'scatter',
            mode: 'lines',
            line: {
              width: 2,
              shape: 'hv', // Horizontal then vertical for step effect
            },
            name: traceName,
            // Add hover info showing the relevant group values only
            hovertemplate:
              relevantGroupByFields.length > 0
                ? `${metric}<br>${groupKey}<br>Lead Time: %{x:.1f}h<br>Value: %{y}<extra></extra>`
                : `${metric}<br>Lead Time: %{x:.1f}h<br>Value: %{y}<extra></extra>`,
          });
        });
    });

    return traces;
  }, [
    processedRows,
    headers,
    tableProperties,
    hasLeadTimeBin,
    selectedMetrics,
    parseDurationForSort,
  ]);

  // Effect to render plot when in plot mode
  useEffect(() => {
    if (currentViewMode === 'plot' && hasLeadTimeBin && plotRef.current && plotData.length > 0) {
      const layout: Partial<Plotly.Layout> = {
        title: {
          text: 'Metrics by Lead Time Bin',
          x: 0.5,
          xanchor: 'center',
        },
        xaxis: {
          title: {
            text: 'Lead Time (hours)',
            standoff: 20,
          },
          type: 'linear',
          showgrid: true,
          gridcolor: 'rgba(0,0,0,0.1)',
        },
        yaxis: {
          title: {
            text: 'Metric Value',
            standoff: 20,
          },
          showgrid: true,
          gridcolor: 'rgba(0,0,0,0.1)',
        },
        margin: { l: 70, r: 50, t: 70, b: 70 },
        showlegend: true,
        legend: {
          x: 1,
          xanchor: 'left',
          y: 1,
        },
        autosize: true,
      };

      void Plotly.react(plotRef.current, plotData, layout, {
        displayModeBar: true,
        modeBarButtonsToRemove: ['pan2d', 'lasso2d', 'select2d'],
        responsive: true,
      }).catch((error) => {
        console.error('MetricsTable: Failed to render plot', error);
      });
    } else if (currentViewMode === 'table' && plotRef.current) {
      // Clear the plot when switching to table mode
      Plotly.purge(plotRef.current);
    }
  }, [currentViewMode, hasLeadTimeBin, plotData]);

  if (loading) {
    return (
      <div className="metrics-table-container">
        {showTitle && (
          <div className="metrics-table-header">
            <h3>{title}</h3>
          </div>
        )}
        <div className="metrics-table-loading">
          <div className="loading-spinner"></div>
          <span>Loading metrics...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="metrics-table-container">
        {showTitle && (
          <div className="metrics-table-header">
            <h3>{title}</h3>
          </div>
        )}
        <div className="metrics-table-error">
          <span>Error loading metrics: {error}</span>
        </div>
      </div>
    );
  }

  if (!metrics || rawRows.length === 0) {
    return (
      <div className="metrics-table-container">
        {showTitle && (
          <div className="metrics-table-header">
            <h3>{title}</h3>
          </div>
        )}
        <div className="metrics-table-empty">
          <span>{emptyMessage}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="metrics-table-container">
      {showTitle && (
        <div className="metrics-table-header">
          <h3>{title}</h3>
          <div className="d-flex align-items-center gap-2">
            <span className="metrics-count">
              ({processedRows.length} rows{hasActiveFilters ? ` of ${rawRows.length}` : ''})
            </span>
          </div>
        </div>
      )}

      {/* Toggle buttons when showTitle is false but hasLeadTimeBin is true and NOT externally controlled */}
      {!showTitle && hasLeadTimeBin && !onViewModeChange && (
        <div
          className="metrics-toggle-header"
          style={{
            padding: '8px 12px',
            borderBottom: '1px solid #e0e0e0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: '#f8f9fa',
          }}
        >
          <ButtonGroup size="sm">
            <Button
              variant={currentViewMode === 'table' ? 'primary' : 'outline-primary'}
              onClick={() => setCurrentViewMode('table')}
            >
              📊 Table
            </Button>
            <Button
              variant={currentViewMode === 'plot' ? 'primary' : 'outline-primary'}
              onClick={() => setCurrentViewMode('plot')}
            >
              📈 Plot
            </Button>
          </ButtonGroup>
          <span className="metrics-count small text-muted">
            ({processedRows.length} rows{hasActiveFilters ? ` of ${rawRows.length}` : ''})
          </span>
        </div>
      )}

      {currentViewMode === 'filters' &&
      tableProperties?.group_by &&
      tableProperties?.group_by?.length > 0 ? (
        <div key="filters-view" className="table-filters p-3" style={{ overflow: 'auto', flex: 1 }}>
          <div className="row">
            {/* Metrics filter section - moved to top */}
            {tableProperties?.metrics?.length > 0 && (
              <div className="col-12 mb-2">
                <div id="metrics-filter-label" className="form-label fw-bold mb-1">
                  Select Metrics
                </div>
                <MultiSelectDropdown
                  options={tableProperties.metrics}
                  selected={selectedMetrics}
                  onChange={setUserSelectedMetrics}
                  allSelectedText="All metrics"
                  noneSelectedText="No metrics"
                  labelledBy="metrics-filter-label"
                />
              </div>
            )}

            {/* Group by column filters */}
            <div className="col-12 mb-1">
              <div className="form-label fw-bold mb-1 text-muted small">Filter by Column</div>
            </div>
            {headers.slice(0, tableProperties.group_by.length).map((header, index) => {
              const uniqueValues = uniqueValuesByColumn[index] || [];
              const selectedValues = filters[index] || [];
              const filterLabelId = `group-by-filter-${index}-label`;

              return (
                <div key={index} className="col-lg-4 col-md-6 mb-2">
                  <div id={filterLabelId} className="form-label fw-bold small mb-1">
                    {header}
                  </div>
                  <MultiSelectDropdown
                    options={uniqueValues}
                    selected={selectedValues}
                    onChange={(newSelected) =>
                      setFilters((prev) => ({ ...prev, [index]: newSelected }))
                    }
                    allSelectedText="All"
                    noneSelectedText="All"
                    labelledBy={filterLabelId}
                  />
                </div>
              );
            })}

            {/* Active filters summary and clear all */}
            {Object.keys(filters).length > 0 && hasActiveFilters && (
              <div className="col-12 mt-2">
                <div className="alert alert-info py-2 d-flex justify-content-between align-items-center mb-0">
                  <span>
                    <strong>Active Filters:</strong>{' '}
                    {Object.values(filters).reduce(
                      (total, f) => total + (Array.isArray(f) ? f.length : 0),
                      0
                    )}{' '}
                    selections
                  </span>
                  <button className="btn btn-sm btn-outline-danger" onClick={clearFilters}>
                    Clear All Filters
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : currentViewMode === 'plot' && hasLeadTimeBin ? (
        <div
          key="plot-view"
          className="metrics-plot-container"
          style={{ height: '100%', minHeight: 0, padding: '10px', display: 'flex' }}
        >
          <div ref={plotRef} style={{ width: '100%', height: '100%' }} />
        </div>
      ) : (
        <div
          key="table-view"
          className="metrics-table-wrapper"
          style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
        >
          {/* Existing filter controls display */}
          {Object.keys(filters).length > 0 && hasActiveFilters && (
            <div
              className="filter-controls"
              style={{
                padding: '8px 12px',
                backgroundColor: '#f8f9fa',
                borderBottom: '1px solid #e0e0e0',
                fontSize: '12px',
              }}
            >
              <span className="text-muted">
                Active filters:{' '}
                {Object.values(filters).filter((f) => (Array.isArray(f) ? f.length > 0 : f)).length}
              </span>
              <button
                className="btn btn-sm btn-outline-secondary ms-2"
                onClick={clearFilters}
                style={{ fontSize: '11px', padding: '2px 8px' }}
              >
                Clear All
              </button>
            </div>
          )}

          <SharedDataTable
            headers={headers}
            rows={processedRows}
            wrapperClassName=""
            wrapperStyle={{ flex: '1 1 auto', minHeight: 0, overflow: 'auto' }}
            tableClassName="table table-sm table-bordered table-hover mb-0 metrics-table"
            tableStyle={{ fontSize: '0.82rem' }}
            theadClassName="table-light sticky-top"
            getHeaderProps={(_header, _index) => {
              return {
                style: { minWidth: '120px' },
              };
            }}
            renderHeaderCell={(header, index) => (
              // should be button, but need to work out styling conflicts
              // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
              <div
                className="sortable-header"
                onKeyDown={() => handleSort(index, header)}
                onClick={() => handleSort(index, header)}
                style={{
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  userSelect: 'none',
                  padding: 0,
                }}
              >
                <span>{headerText(header)}</span>
                <span
                  className="sort-indicator"
                  style={{
                    opacity: sortConfig.column === index ? 1 : 0.3,
                    fontSize: '0.7rem',
                    marginLeft: '3px',
                  }}
                >
                  {sortConfig.column === index ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '⇅'}
                </span>
              </div>
            )}
            renderCell={(row, _header, _rowIndex, cellIndex) => row[cellIndex]}
            getCellProps={(_row, _header, _rowIndex, cellIndex) => ({
              className:
                cellIndex < (tableProperties?.group_by?.length || 0)
                  ? 'group-by-cell'
                  : 'metric-cell',
            })}
          />
        </div>
      )}
    </div>
  );
};

export default MetricsTable;
