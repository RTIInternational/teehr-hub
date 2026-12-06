import Plotly from 'plotly.js-strict-dist-min';
import { useEffect, useMemo, useRef } from 'react';
import { Card, Spinner } from 'react-bootstrap';

import type { MapLocation } from '@/shared/types/locations';
import { getMetricLabel } from '@/shared/utils/mapMetrics';

import { useFilters } from '../hooks/useFilters';
import { useSelection } from '../hooks/useSelection';
import { useLeadTimeResults } from '../queries/nwmd';

const finite = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

type LeadTimeBinPlotProps = {
  selectedLocation: MapLocation | null;
};

/** The selected gage's metric in each lead time bin, with its interval when it has one. */
const LeadTimeBinPlot = ({ selectedLocation }: LeadTimeBinPlotProps) => {
  const location = selectedLocation?.primary_location_id;
  const { mapFilters } = useFilters();
  const { source, options, ready } = useSelection();
  const results = useLeadTimeResults(source, options, mapFilters, location, ready);
  const plotRef = useRef<HTMLDivElement>(null);

  const metricName = mapFilters.metricName;
  const interval = metricName ? options?.intervals[metricName] : undefined;

  const points = useMemo(() => {
    if (!metricName || !results.data || !options) return [];
    const byBin = new Map(results.data.map((row) => [String(row.lead_time_bin), row]));
    return options.leadTimeBins.flatMap((bin) => {
      const row = byBin.get(bin);
      const value = row ? finite(row[metricName]) : null;
      if (value === null) return [];
      const lower = interval ? finite(row![interval[0]]) : null;
      const upper = interval ? finite(row![interval[1]]) : null;
      return [{ bin, value, lower, upper }];
    });
  }, [results.data, options, metricName, interval]);

  useEffect(() => {
    if (!plotRef.current) return;
    if (!points.length || !metricName) {
      Plotly.purge(plotRef.current);
      return;
    }
    const metricLabel = getMetricLabel(metricName);
    const withCi = points.every((p) => p.lower !== null && p.upper !== null);
    const trace: Plotly.Data = {
      x: points.map((p) => p.bin),
      y: points.map((p) => p.value),
      type: 'bar',
      marker: { color: '#0d6efd', line: { color: '#0a58ca', width: 1 } },
      customdata: points.map((p) => [p.lower, p.upper]),
      hovertemplate:
        '<b>Lead time</b>: %{x}<br>' +
        `<b>${metricLabel}</b>: %{y:.2f}` +
        (withCi ? '<br><b>95% CI</b>: %{customdata[0]:.2f} -- %{customdata[1]:.2f}' : '') +
        '<extra></extra>',
      ...(withCi && {
        error_y: {
          type: 'data',
          array: points.map((p) => p.upper! - p.value),
          arrayminus: points.map((p) => p.value - p.lower!),
          color: '#000000',
          thickness: 1,
          width: 6,
        },
      }),
    };
    const layout: Partial<Plotly.Layout> = {
      margin: { l: 70, r: 20, t: 20, b: 100 },
      xaxis: { title: { text: 'Lead time' }, type: 'category', tickangle: -90, automargin: true },
      yaxis: { title: { text: metricLabel } },
      showlegend: false,
    };
    void Plotly.react(plotRef.current, [trace], layout, {
      responsive: true,
      displayModeBar: 'hover',
    }).catch((error) => {
      console.error('Failed to render LeadTimeBinPlot', error);
    });
  }, [points, metricName]);

  const message = !location
    ? 'Select a location to view lead-time metrics.'
    : !metricName
      ? 'Select a metric to view the lead-time bin plot.'
      : results.isError
        ? `Couldn't load lead-time metrics: ${results.error.message}`
        : !results.isLoading && !points.length
          ? 'No lead-time bin data found for current filters.'
          : null;

  return (
    <Card className="shadow-lg h-100 d-flex flex-column" style={{ borderRadius: '8px' }}>
      <Card.Body className="p-2 d-flex flex-column" style={{ minHeight: 0 }}>
        {message ? (
          <div className="d-flex align-items-center justify-content-center text-muted h-100">
            {message}
          </div>
        ) : results.isLoading ? (
          <div className="d-flex align-items-center justify-content-center h-100">
            <div className="text-center">
              <Spinner animation="border" size="sm" />
              <div className="small text-muted mt-2">Loading lead-time metrics...</div>
            </div>
          </div>
        ) : (
          <div ref={plotRef} style={{ width: '100%', height: '100%' }} />
        )}
      </Card.Body>
    </Card>
  );
};

export default LeadTimeBinPlot;
