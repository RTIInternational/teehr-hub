/**
 * When each dataset has data: one heatmap, a row per dataset and a column per month,
 * colored by rows per day on a log scale (a year partition fills its months). From
 * table metadata (`coverage`), so it costs nothing to draw however large the datasets.
 */
import Plotly from 'plotly.js-strict-dist-min';
import { useEffect, useRef } from 'react';

import { coverageGrid } from '../utils/coverage';

type Props = {
  /** One row each, top to bottom: rows per partition (`2025-03` or `2025`). */
  datasets: { name: string; partitions: { partition: string; rows: number }[] }[];
  selected?: string | null;
  onSelect?: (name: string) => void;
};

const COLORSCALE: [number, string][] = [
  [0, '#deebf7'],
  [0.5, '#6baed6'],
  [1, '#08306b'],
];

const DatasetCoverageChart = ({ datasets, selected = null, onSelect }: Props) => {
  const plotRef = useRef<HTMLDivElement & Plotly.PlotlyHTMLElement>(null);

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    if (!datasets.length) {
      Plotly.purge(el);
      return;
    }
    // Top to bottom in the table's order (a heatmap's first row is at the bottom).
    const grid = coverageGrid([...datasets].reverse());
    const names = grid.names;
    if (!grid.edges.length) {
      Plotly.purge(el);
      return;
    }
    const logs = grid.rowsPerDay.flat().filter((v): v is number => v !== null);
    const [zmin, zmax] = [Math.log10(Math.min(...logs)), Math.log10(Math.max(...logs))];
    const traces: Plotly.Data[] = [
      {
        type: 'heatmap',
        x: grid.edges,
        y: names,
        z: grid.rowsPerDay.map((r) => r.map((v) => (v === null ? null : Math.log10(v)))),
        // A heatmap's text is per cell, like z (Plotly's types only allow a flat list).
        text: grid.labels as unknown as string[],
        hovertemplate: '<b>%{y}</b><br>%{text}<extra></extra>',
        zmin,
        zmax: zmax > zmin ? zmax : zmin + 1,
        colorscale: COLORSCALE,
        colorbar: {
          title: { text: 'Rows / day', side: 'right' },
          tickvals: [zmin, zmax],
          ticktext: [
            Math.round(10 ** zmin).toLocaleString(),
            Math.round(10 ** zmax).toLocaleString(),
          ],
          thickness: 10,
        },
        hoverongaps: false,
        xgap: 0,
        ygap: 2,
      },
    ];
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
          if (typeof name === 'string') onSelect?.(name);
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
