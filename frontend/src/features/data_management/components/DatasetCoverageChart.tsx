/**
 * When each dataset has data: a row per dataset, a cell per month (or year, for
 * datasets partitioned by year), colored by rows per day on a log scale. From table
 * metadata (`coverage`), so it costs nothing to draw however large the datasets.
 */
import Plotly from 'plotly.js-dist-min';
import { useEffect, useRef } from 'react';

import type { DatasetRow } from '../queries/datasets';
import { coverageCells } from '../utils/coverage';

type Props = {
  datasets: DatasetRow[];
  selected: string | null;
  onSelect: (name: string) => void;
};

const COLORSCALE: [number, string][] = [
  [0, '#deebf7'],
  [0.5, '#6baed6'],
  [1, '#08306b'],
];

const DatasetCoverageChart = ({ datasets, selected, onSelect }: Props) => {
  const plotRef = useRef<HTMLDivElement & Plotly.PlotlyHTMLElement>(null);

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    if (!datasets.length) {
      Plotly.purge(el);
      return;
    }
    // Top to bottom in the table's order.
    const names = datasets.map((d) => d.name).reverse();
    const cells = datasets.map((d) => ({ d, ...coverageCells(d.partitions) }));
    const logs = cells.flatMap((c) => c.rowsPerDay.filter((v): v is number => v !== null));
    const [zmin, zmax] = logs.length
      ? [Math.log10(Math.min(...logs)), Math.log10(Math.max(...logs))]
      : [0, 1];
    // A heatmap per dataset with data (Plotly can't draw an empty one), so each row has
    // its own cells: months for most, years for datasets partitioned by year.
    const withData = cells.filter((c) => c.rows.length > 0);
    const heatmaps: Plotly.Data[] = withData.map(({ d, edges, rowsPerDay, rows }, i) => ({
      type: 'heatmap',
      x: edges,
      y: [d.name],
      z: [rowsPerDay.map((v) => (v === null ? null : Math.log10(v)))],
      // A heatmap's text is per cell, like z (Plotly's types only allow a flat list).
      text: [
        rows.map((n, j) => `${edges[j]} to ${edges[j + 1]}<br>${n.toLocaleString()} rows`),
      ] as unknown as string[],
      hovertemplate: '<b>%{y}</b><br>%{text}<extra></extra>',
      zmin,
      zmax,
      colorscale: COLORSCALE,
      showscale: i === 0,
      colorbar: {
        title: { text: 'Rows / day', side: 'right' },
        tickvals: [zmin, zmax],
        ticktext: [
          Math.round(10 ** zmin).toLocaleString(),
          Math.round(10 ** zmax).toLocaleString(),
        ],
        thickness: 10,
      },
      xgap: 0,
      ygap: 2,
    }));
    // Every dataset keeps its row, data or not: an invisible marker per name.
    const anchor = withData[0]?.edges[0] ?? new Date().toISOString().slice(0, 10);
    const rowsTrace: Plotly.Data = {
      type: 'scatter',
      mode: 'markers',
      x: names.map(() => anchor),
      y: names,
      marker: { opacity: 0 },
      hoverinfo: 'skip',
      showlegend: false,
    };
    const traces = [rowsTrace, ...heatmaps];
    const row = selected ? names.indexOf(selected) : -1;
    const layout: Partial<Plotly.Layout> = {
      margin: { l: 10, r: 10, t: 10, b: 30 },
      xaxis: { type: 'date' },
      yaxis: {
        type: 'category',
        categoryorder: 'array',
        categoryarray: names,
        automargin: true,
        tickfont: { size: 11 },
      },
      shapes:
        row >= 0
          ? [
              {
                type: 'rect',
                xref: 'paper',
                x0: 0,
                x1: 1,
                yref: 'y',
                y0: row - 0.5,
                y1: row + 0.5,
                line: { color: '#0d6efd', width: 2 },
                fillcolor: 'rgba(0,0,0,0)',
              },
            ]
          : [],
      showlegend: false,
    };
    void Plotly.react(el, traces, layout, { responsive: true, displayModeBar: 'hover' }).then(
      () => {
        el.removeAllListeners?.('plotly_click');
        el.on('plotly_click', (event) => {
          const name = event.points[0]?.y;
          if (typeof name === 'string') onSelect(name);
        });
      },
      (error) => console.error('Failed to render DatasetCoverageChart', error)
    );
  }, [datasets, selected, onSelect]);

  useEffect(() => {
    const el = plotRef.current;
    return () => {
      if (el) Plotly.purge(el);
    };
  }, []);

  return <div ref={plotRef} style={{ width: '100%', height: '100%' }} />;
};

export default DatasetCoverageChart;
