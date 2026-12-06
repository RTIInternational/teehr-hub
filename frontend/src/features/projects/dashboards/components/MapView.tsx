/**
 * A map of features (MapLibre GL; VeriRace's ``components/MapView.tsx`` without vector
 * tiles): polygons as translucent fills with outlines, lines as strokes, points as
 * circles, over an OpenFreeMap basemap (no key). Hovering a feature lists what it holds;
 * clicking pins that, or picks the feature (``onPick``). A feature whose ``_picked``
 * property is true is drawn heavier.
 */

import maplibregl, {
  type GeoJSONSource,
  type LngLatBoundsLike,
  type Map as MlMap,
} from 'maplibre-gl';

import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'react';

import { bounds, type FeatureCollection } from '../model/geo';
import { useLatest } from './useLatest';

export type { FeatureCollection };

const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const ACCENT = '#0d6efd';

/** The lower 48, when there's nothing to fit. */
const LOWER_48: [number, number, number, number] = [-125, 24, -66, 50];

/** Colour features by a numeric property: ``ramp[i]`` at ``stops[i]``, or in classes. */
export interface ColorBy {
  property: string;
  ramp: string[];
  /** A gradient's values, one per ramp colour (ascending); with ``classes``, the
   * ``ramp.length - 1`` breaks between them. Values past the ends take the end colours. */
  stops: number[];
  classes?: boolean;
}

/** Paint for a feature: the ramp's colour for its value (grey without one), else the
 * accent. */
function paintColor(color: ColorBy | undefined): unknown {
  if (!color) return ACCENT;
  const value = ['get', color.property];
  const ascending = color.stops.every((v, i) => i === 0 || v > color.stops[i - 1]);
  let paint: unknown = color.ramp[color.ramp.length - 1]; // one value: one colour
  if (color.classes && ascending) {
    paint = [
      'step',
      value,
      color.ramp[0],
      ...color.stops.flatMap((b, i) => [b, color.ramp[i + 1]]),
    ];
  } else if (ascending && color.stops.length > 1) {
    paint = [
      'interpolate',
      ['linear'],
      value,
      ...color.stops.flatMap((v, i) => [v, color.ramp[i]]),
    ];
  }
  return ['case', ['==', ['typeof', value], 'number'], paint, '#9aa3ad'];
}

const isPolygon = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
const isLine = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
const isPoint = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false];
const PICKED = ['==', ['get', '_picked'], true];
const HOVER = ['boolean', ['feature-state', 'hover'], false];

/** Lines take the colour; polygon outlines stay neutral when colouring by value. */
function lineColor(colorBy: ColorBy | undefined): unknown {
  const color = paintColor(colorBy);
  return colorBy ? ['case', isLine, color, '#475467'] : color;
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Add the features and their three layers (fill, line, circle) to a loaded style. */
function addData(map: MlMap, data: FeatureCollection | undefined, colorBy: ColorBy | undefined) {
  const color = paintColor(colorBy) as string;
  map.addSource('features', {
    type: 'geojson',
    data: (data ?? EMPTY) as never,
    generateId: true, // ids for hover
  });
  map.addLayer({
    id: 'fill',
    type: 'fill',
    source: 'features',
    filter: isPolygon as never,
    paint: {
      'fill-color': color,
      'fill-opacity': (colorBy ? ['case', HOVER, 0.9, 0.72] : ['case', HOVER, 0.35, 0.18]) as never,
    },
  });
  map.addLayer({
    id: 'line',
    type: 'line',
    source: 'features',
    filter: ['any', isPolygon, isLine] as never,
    paint: {
      'line-color': lineColor(colorBy) as never,
      'line-width': ['case', PICKED, 3.5, isLine, 2.5, 1] as never,
    },
  });
  map.addLayer({
    id: 'point',
    type: 'circle',
    source: 'features',
    filter: isPoint as never,
    paint: {
      'circle-color': color,
      'circle-radius': ['case', PICKED, 8, HOVER, 7, 5] as never,
      'circle-stroke-color': ['case', PICKED, '#12181f', '#ffffff'] as never,
      'circle-stroke-width': ['case', PICKED, 3, 1.5] as never,
    },
  });
}

/** What a popup lists for a feature: label and value pairs. */
export type Describe = (properties: Record<string, unknown>) => [string, string][];

const asIs: Describe = (props) =>
  Object.entries(props).map(([k, v]) => [
    k,
    v === null || v === undefined ? '–' : typeof v === 'string' ? v : JSON.stringify(v),
  ]);

/** A popup's content: label and value pairs as a small table (text only, no HTML). */
function popupTable(entries: [string, string][]): HTMLElement {
  const table = document.createElement('table');
  table.className = 'map-popup';
  for (const [k, v] of entries) {
    const tr = table.insertRow();
    const th = document.createElement('th');
    th.textContent = k;
    tr.appendChild(th);
    tr.insertCell().textContent = v;
  }
  return table;
}

export default function MapView({
  data,
  height = 440,
  colorBy,
  describe = asIs,
  onPick,
}: {
  data?: FeatureCollection;
  height?: number;
  /** Colour features by a numeric property (a choropleth); the accent without. */
  colorBy?: ColorBy;
  /** What hovering or clicking a feature lists (its attributes as they are, by default). */
  describe?: Describe;
  /** Clicking a feature picks it (rather than pinning its details). */
  onPick?: (properties: Record<string, unknown>) => void;
}) {
  const pickRef = useLatest(onPick);
  const colorRef = useLatest(colorBy);
  const describeRef = useLatest(describe);
  const dataRef = useLatest(data);
  const host = useRef<HTMLElement>(null);
  const map = useRef<MlMap | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const box = dataRef.current ? bounds(dataRef.current) : null;
    const m = new maplibregl.Map({
      container: host.current,
      style: STYLE,
      bounds: (box ?? LOWER_48) as LngLatBoundsLike,
      fitBoundsOptions: { padding: 40, maxZoom: 12 },
      attributionControl: { compact: true },
    });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    m.on('load', () => {
      addData(m, dataRef.current, colorRef.current);
      m.resize();
    });
    // MapLibre follows the window, not its container: resize with the container too.
    const resized = new ResizeObserver(() => m.resize());
    resized.observe(host.current);
    let hovered: string | number | undefined;
    const target = { source: 'features' };
    const layers = ['point', 'line', 'fill'];
    const at = (point: maplibregl.PointLike) =>
      m.queryRenderedFeatures(point, { layers: layers.filter((l) => m.getLayer(l)) })[0];
    const tip = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      maxWidth: '340px',
      offset: 12,
    });
    m.on('mousemove', (e) => {
      const f = at(e.point);
      if (hovered !== undefined) m.setFeatureState({ ...target, id: hovered }, { hover: false });
      if (f?.id !== hovered && f) tip.setDOMContent(popupTable(describeRef.current(f.properties)));
      hovered = f?.id;
      if (hovered !== undefined) m.setFeatureState({ ...target, id: hovered }, { hover: true });
      m.getCanvas().style.cursor = f ? 'pointer' : '';
      if (f) tip.setLngLat(e.lngLat).addTo(m);
      else tip.remove();
    });
    m.getCanvas().addEventListener('mouseleave', () => tip.remove());
    m.on('click', (e) => {
      const f = at(e.point);
      if (!f) return;
      if (pickRef.current) {
        pickRef.current(f.properties);
        return;
      }
      tip.remove();
      new maplibregl.Popup({ maxWidth: '340px' })
        .setLngLat(e.lngLat)
        .setDOMContent(popupTable(describeRef.current(f.properties)))
        .addTo(m);
    });
    return () => {
      resized.disconnect();
      m.remove();
      map.current = null;
    };
  }, [colorRef, dataRef, describeRef, pickRef]);

  useEffect(() => {
    const source = map.current?.getSource('features') as GeoJSONSource | undefined;
    source?.setData((data ?? EMPTY) as never);
  }, [data]);

  useEffect(() => {
    const m = map.current;
    if (!m?.getLayer('fill')) return;
    const color = paintColor(colorBy);
    m.setPaintProperty('fill', 'fill-color', color as never);
    m.setPaintProperty('point', 'circle-color', color as never);
    m.setPaintProperty('line', 'line-color', lineColor(colorBy) as never);
  }, [colorBy]);

  return (
    <section
      ref={host}
      className="map-view"
      style={{ height }}
      aria-label="Map of the results' places"
    />
  );
}
