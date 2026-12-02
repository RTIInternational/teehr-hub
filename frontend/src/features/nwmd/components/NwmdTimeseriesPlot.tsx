import { useMemo, useState } from 'react';
import { Card, Form, Spinner } from 'react-bootstrap';

import PlotlyChart from '@/shared/components/PlotlyChart';
import { primaryDataset, useForecasts, useObservations } from '@/shared/evaluations';
import type { MapLocation } from '@/shared/types/locations';
import {
  filterWaterYearMonthOptions,
  getWaterYearMonthOptionsFromQuarters,
} from '@/shared/utils/dates';

import { useFilters } from '../hooks/useFilters';
import { useSecondaryKey, useSelection } from '../hooks/useSelection';

const MONTH_ORDER = [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const monthRank = (monthNumber: number) => {
  const idx = MONTH_ORDER.indexOf(monthNumber);
  return idx < 0 ? Number.MAX_SAFE_INTEGER : idx;
};
const monthKey = (monthNumber: number) => String(monthNumber).padStart(2, '0');

/** A calendar month in UTC: [first instant, first instant of the next). */
const utcMonth = (calendarYear: number, monthNumber: number) => ({
  start: new Date(Date.UTC(calendarYear, monthNumber - 1, 1)),
  end: new Date(Date.UTC(calendarYear, monthNumber, 1)),
});

type NwmdTimeseriesPlotProps = {
  selectedLocation: MapLocation | null;
};

/**
 * The selected gage's observations over a month, and the forecasts issued in it from the
 * selected configuration (one line each).
 */
const NwmdTimeseriesPlot = ({ selectedLocation }: NwmdTimeseriesPlotProps) => {
  const { mapFilters } = useFilters();
  const { source, options } = useSelection();
  const [waterYearPreference, setWaterYearPreference] = useState<string | null>(null);
  const [monthPreference, setMonthPreference] = useState<string | null>(null);

  const temporalOptions = useMemo(
    () =>
      filterWaterYearMonthOptions(getWaterYearMonthOptionsFromQuarters(options?.quarters ?? []), {
        mapWaterYear: mapFilters.waterYear,
        mapQuarter: mapFilters.quarter,
        selectedWaterYear: null,
      }),
    [options?.quarters, mapFilters.waterYear, mapFilters.quarter]
  );

  const selectedWaterYear = useMemo(() => {
    const years = temporalOptions.availableWaterYears;
    if (!years.length) return null;
    return waterYearPreference && years.includes(waterYearPreference)
      ? waterYearPreference
      : years[0];
  }, [temporalOptions.availableWaterYears, waterYearPreference]);

  const availableMonths = useMemo(
    () =>
      selectedWaterYear
        ? temporalOptions.constrained
            .filter((item) => item.waterYear === selectedWaterYear)
            .toSorted((a, b) => monthRank(a.monthNumber) - monthRank(b.monthNumber))
        : [],
    [temporalOptions.constrained, selectedWaterYear]
  );

  const selectedMonth = useMemo(() => {
    if (!availableMonths.length) return null;
    const preferred = availableMonths.find((m) => monthKey(m.monthNumber) === monthPreference);
    if (preferred) return preferred;
    return availableMonths.toSorted(
      (a, b) => b.calendarYear - a.calendarYear || b.monthNumber - a.monthNumber
    )[0];
  }, [availableMonths, monthPreference]);

  const month = selectedMonth
    ? utcMonth(selectedMonth.calendarYear, selectedMonth.monthNumber)
    : null;
  const location = selectedLocation?.primary_location_id;
  const secondary = useSecondaryKey(location);
  const window = secondary.isLoading ? null : month;
  const observed = useObservations(primaryDataset(source?.spec), location, window);
  const forecast = useForecasts(
    source && location && secondary.key && window
      ? { source, location, secondaryKey: secondary.key, window }
      : null
  );
  const timeseries = {
    isLoading: observed.isLoading || forecast.isLoading,
    error: observed.error ?? forecast.error,
  };
  const primaryData = observed.data ?? [];
  const secondaryData = forecast.data ?? [];
  const hasData = primaryData.length > 0 || secondaryData.length > 0;

  return (
    <Card className="shadow-lg h-100 d-flex flex-column" style={{ borderRadius: '8px' }}>
      <Card.Body className="p-0 d-flex flex-column flex-grow-1 overflow-hidden">
        <div className="px-2 pt-2 pb-1 border-bottom">
          <div className="d-flex gap-2">
            <Form.Group className="flex-grow-1" style={{ maxWidth: '150px' }}>
              <Form.Label className="small fw-bold mb-1">Water Year</Form.Label>
              <Form.Select
                size="sm"
                value={selectedWaterYear ?? ''}
                onChange={(e) => setWaterYearPreference(e.target.value || null)}
                disabled={temporalOptions.availableWaterYears.length === 0}
              >
                {temporalOptions.availableWaterYears.map((waterYear) => (
                  <option key={waterYear} value={waterYear}>
                    {waterYear}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>

            <Form.Group className="flex-grow-1" style={{ maxWidth: '150px' }}>
              <Form.Label className="small fw-bold mb-1">Month</Form.Label>
              <Form.Select
                size="sm"
                value={selectedMonth ? monthKey(selectedMonth.monthNumber) : ''}
                onChange={(e) => setMonthPreference(e.target.value || null)}
                disabled={availableMonths.length === 0}
              >
                {availableMonths.map((month) => (
                  <option key={monthKey(month.monthNumber)} value={monthKey(month.monthNumber)}>
                    {month.monthName}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>
          </div>
        </div>

        {!selectedLocation ? (
          <div className="d-flex align-items-center justify-content-center flex-grow-1 text-muted">
            <div className="text-center">
              <div style={{ fontSize: '3rem' }}>📍</div>
              <h5>Select a Location</h5>
              <p>Click on a location on the map to view its time series data.</p>
            </div>
          </div>
        ) : timeseries.isLoading || secondary.isLoading ? (
          <div className="d-flex justify-content-center align-items-center flex-grow-1">
            <div className="text-center">
              <Spinner animation="border" variant="primary" />
              <div className="mt-2 small text-muted">Loading timeseries data...</div>
            </div>
          </div>
        ) : hasData ? (
          <div className="flex-grow-1 p-2" style={{ overflow: 'hidden', minHeight: 0 }}>
            <PlotlyChart
              selectedLocation={selectedLocation}
              primaryData={primaryData}
              secondaryData={secondaryData}
              height="100%"
              allowForecastSelect={true}
              showLegend={false}
            />
          </div>
        ) : (
          <div className="d-flex align-items-center justify-content-center flex-grow-1">
            <div className="text-center text-muted">
              <div style={{ fontSize: '2rem' }}>📊</div>
              <h6>No Data Available</h6>
              <p className="small">
                {timeseries.error
                  ? `Couldn't load the timeseries: ${timeseries.error.message}`
                  : 'No observations or forecasts at this location in the selected month.'}
              </p>
            </div>
          </div>
        )}
      </Card.Body>
    </Card>
  );
};

export default NwmdTimeseriesPlot;
