/**
 * A Plotly figure in the page (VeriRace's ``components/Plot.tsx``): loads Plotly on first
 * use and resizes with its box. The hub is light only, so the theme is fixed.
 */

import { useEffect, useRef, useState } from 'react';

import { CONFIG, type Figure, type Theme } from '../model/figures';

type PlotlyApi = typeof import('plotly.js-strict-dist-min');
let loading: Promise<PlotlyApi> | null = null;

/** Plotly, loaded once (a separate chunk, fetched by the first page with a chart). */
export function loadPlotly(): Promise<PlotlyApi> {
  loading ??= import('plotly.js-strict-dist-min').then((m) => (m.default ?? m) as PlotlyApi);
  return loading;
}

/** The charts' colours: eight series colours checked for colour-blind viewers. */
export const THEME: Theme = {
  series: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'],
  fg: '#212529',
  muted: '#5c636a',
  inkMuted: '#898781',
  grid: '#e1e0d9',
  axis: '#c3c2b7',
  bg: '#ffffff',
  line: '#dee2e6',
  font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
};

/** Draw ``figure`` (built by ``build``). */
export function Plot({ build, label }: { build: (theme: Theme) => Figure; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const el = ref.current;
    if (!el) return;
    const { data, layout } = build(THEME);
    // Plotly sizes itself to this div whenever it re-measures, so the div holds the
    // figure's height; without, it shrinks to the CSS min-height.
    el.style.height = layout.height ? `${layout.height}px` : '';
    loadPlotly()
      .then((Plotly) => {
        if (live) void Plotly.react(el, data as never, layout as never, CONFIG as never);
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : 'Plotly failed to load');
      });
    return () => {
      live = false;
    };
  }, [build]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      void loadPlotly().then((Plotly) => el.isConnected && Plotly.Plots.resize(el));
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      void loadPlotly().then((Plotly) => Plotly.purge(el));
    };
  }, []);
  if (error) return <p className="text-danger small">Couldn’t draw the chart: {error}</p>;
  // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
  return <div ref={ref} className="plot" role="img" aria-label={label} />;
}
