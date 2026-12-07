/**
 * Results on a map (VeriRace's ``components/ResultsMap.tsx``, places from each row's
 * ``geometry``): each place coloured by a metric, on a scale that suits it
 * (``colorScale``), with a legend. Selects pick one row per place from the other grouping
 * columns that vary within a place, offering only combinations that exist; columns that
 * are facts about the place show in its popup. Hovering a place lists its values;
 * clicking pins them, or picks the place (``onPick``).
 */

import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { Form } from 'react-bootstrap';

import type { LayerTiles } from '@/shared/pmtiles';
import type { Row } from '@/shared/v1';

import { colorScale, SCALE_MODES, type ColorScale, type ScaleMode } from '../model/colorScale';
import { cellText, decimalsFor, kindOf, label, show } from '../model/format';
import type { FeatureCollection } from '../model/geo';
import { determinedBy, facets, intervalColumns, metricColumns } from '../model/results';
import { PREFERRED } from './Chart';
import type { ColorBy, Describe } from './MapView';
import { keepInRange, useValueRanges, ValueRange } from './ValueRange';

const MapView = lazy(() => import('./MapView'));

/** The grouping column the geometry belongs to: each of its values has one geometry. */
export function geometryKey(rows: Row[], groupBy: string[]): string | null {
  const candidates = groupBy.filter((g) => g !== 'secondary_dataset');
  return (
    candidates.find((g) => {
      const seen = new Map<string, string>();
      return rows.every((r) => {
        const shape = JSON.stringify(r.geometry ?? null);
        const key = cellText(r[g]);
        if (seen.has(key) && seen.get(key) !== shape) return false;
        seen.set(key, shape);
        return true;
      });
    }) ?? null
  );
}

export function ResultsMap({
  rows,
  groupBy,
  tiles = null,
  controls,
  metric: initial,
  fixed = false,
  height = 440,
  onPick,
  picked,
  rangeBoxes = false,
  rangeSlider = false,
}: {
  rows: Row[];
  groupBy: string[];
  /** The places' layer's vector tiles: draw the shapes from them, joined by each row's
   * ``_place`` (its location key); rows' geometry then only fits the view. */
  tiles?: LayerTiles | null;
  /** The metric to colour by at first (default: a preferred one). */
  metric?: string;
  /** More controls for the row above the map. */
  controls?: ReactNode;
  /** ``metric`` is set by the page (a dashboard panel's colour): follow it. */
  fixed?: boolean;
  height?: number;
  /** Clicking a place picks it: its key (the results' place column, e.g. a gage). */
  onPick?: (key: string) => void;
  /** The picked place's key, drawn heavier. */
  picked?: string | null;
  rangeBoxes?: boolean;
  rangeSlider?: boolean;
}) {
  const key = useMemo(() => geometryKey(rows, groupBy), [rows, groupBy]);
  const numeric = useMemo(() => metricColumns(rows, groupBy), [rows, groupBy]);
  const [chosenMetric, setMetric] = useState(
    () =>
      (initial && numeric.includes(initial) ? initial : undefined) ??
      PREFERRED.find((m) => numeric.includes(m)) ??
      numeric.find((m) => m !== 'count') ??
      numeric[0]
  );
  const metric = fixed && initial ? initial : chosenMetric;
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<ScaleMode>('auto');
  const ranges = useValueRanges(metric ?? '');
  if (!key || !metric) return null;
  const facetKeys = groupBy.filter((g) => g !== key && !determinedBy(rows, [key], g));
  const shown = facets(rows, facetKeys, chosen);
  const placed = shown.rows.filter((r) => r.geometry);
  const inRange = keepInRange(placed, metric, ranges.range);
  const kept = inRange.rows;
  const values = kept
    .map((r) => r[metric])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const scale = colorScale(metric, values, mode, false);
  const colorBy: ColorBy = {
    property: metric,
    ramp: scale.ramp,
    stops: scale.stops,
    classes: scale.classes,
  };
  const data: FeatureCollection = {
    type: 'FeatureCollection',
    features: kept.map((r) => {
      const { geometry, ...props } = r;
      const isPicked = picked != null && cellText(r[key]) === picked;
      return {
        type: 'Feature',
        geometry: geometry as never,
        properties: { ...props, _picked: isPicked },
      };
    }),
  };
  const columns = Object.keys(kept[0] ?? rows[0]).filter((c) => c !== 'geometry');
  const decimals = Object.fromEntries(columns.map((c) => [c, decimalsFor(kept.map((r) => r[c]))]));
  const fmt = (c: string, v: unknown) => show(c, v, kindOf(c, [v]), decimals[c] ?? 3).text || '–';
  const describe: Describe = (props) => {
    const groups = groupBy.map((g): [string, string] => [label(g), fmt(g, props[g])]);
    const metrics = metricColumns([props as Row], groupBy).map((m): [string, string] => {
      const iv = intervalColumns(columns, m);
      const bounds =
        iv && props[iv[0]] != null ? ` [${fmt(m, props[iv[0]])}, ${fmt(m, props[iv[1]])}]` : '';
      return [label(m), `${fmt(m, props[m])}${bounds}`];
    });
    return [...groups, ...metrics];
  };
  const pickOf = (feature: Record<string, unknown>) => {
    if (feature[key] != null) onPick?.(cellText(feature[key]));
  };
  const missing = kept.length - values.length;
  return (
    <div className="results-map">
      <div className="chart-controls">
        {!fixed && (
          <label className="d-inline-flex align-items-center gap-1 small">
            Map
            <Form.Select
              size="sm"
              value={metric}
              onChange={(e) => setMetric(e.target.value)}
              aria-label="Map metric"
              style={{ width: 'auto' }}
            >
              {numeric.map((m) => (
                <option key={m} value={m}>
                  {label(m)}
                </option>
              ))}
            </Form.Select>
          </label>
        )}
        {facetKeys.map((k) => (
          <label key={k} className="d-inline-flex align-items-center gap-1 small">
            {label(k)}
            <Form.Select
              size="sm"
              value={shown.selected[k]}
              onChange={(e) => setChosen({ ...chosen, [k]: e.target.value })}
              style={{ width: 'auto' }}
            >
              {shown.options[k].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </Form.Select>
          </label>
        ))}
        <ValueRange
          what={label(metric)}
          typed={ranges.typed}
          onChange={ranges.set}
          left={inRange.left}
          of={inRange.of}
          values={inRange.values}
          boxes={rangeBoxes}
          slider={rangeSlider}
        />
        <label className="d-inline-flex align-items-center gap-1 small">
          Scale
          <Form.Select
            size="sm"
            value={mode}
            onChange={(e) => setMode(e.target.value as ScaleMode)}
            aria-label="Map scale"
            style={{ width: 'auto' }}
          >
            {SCALE_MODES.map(([m, text]) => (
              <option key={m} value={m}>
                {text}
              </option>
            ))}
          </Form.Select>
        </label>
        {controls}
      </div>
      <Suspense fallback={<div className="text-muted small">Loading the map…</div>}>
        <MapView
          data={data}
          tiles={tiles}
          colorBy={colorBy}
          describe={describe}
          height={height}
          onPick={onPick ? pickOf : undefined}
        />
      </Suspense>
      <div className="map-legend" aria-label={`${label(metric)} colour scale`}>
        <span>
          {label(metric)} by {label(key)}
        </span>
        {values.length ? <Legend scale={scale} fmt={(v) => fmt(metric, v)} /> : <span>–</span>}
        {missing > 0 && (
          <span className="text-muted">
            <span className="map-swatch" /> no value ({missing})
          </span>
        )}
        <span className="text-muted">
          Hover a place for its values; {onPick ? 'click to choose it.' : 'click to pin them.'}
        </span>
      </div>
    </div>
  );
}

/** The scale's colours and values: a gradient (with "≤"/"≥" at clipped ends), or classes. */
function Legend({ scale, fmt }: { scale: ColorScale; fmt: (v: number) => string }) {
  if (scale.classes) {
    const edges = [scale.lo, ...scale.stops, scale.hi];
    return (
      <span className="map-classes" title={scale.note}>
        {scale.ramp.map((c, i) => (
          <span key={c} className="map-class">
            <span className="map-swatch" style={{ background: c }} />
            <span className="tabular">
              {fmt(edges[i])}–{fmt(edges[i + 1])}
            </span>
          </span>
        ))}
      </span>
    );
  }
  const span = scale.hi - scale.lo || 1;
  const gradient = scale.ramp.map(
    (c, i) => `${c} ${(((scale.stops[i] - scale.lo) / span) * 100).toFixed(1)}%`
  );
  const past = [
    scale.below && `${scale.below} below`,
    scale.above && `${scale.above} above`,
  ].filter(Boolean);
  return (
    <>
      <span className="tabular">
        {scale.below ? '≤ ' : ''}
        {fmt(scale.lo)}
      </span>
      <span
        className="map-ramp"
        style={{ background: `linear-gradient(to right, ${gradient.join(', ')})` }}
      />
      <span className="tabular">
        {scale.above ? '≥ ' : ''}
        {fmt(scale.hi)}
      </span>
      <span className="text-muted">
        ({scale.note}
        {past.length ? `; ${past.join(', ')} in the end colours` : ''})
      </span>
    </>
  );
}
