/**
 * A map of features (MapLibre GL; VeriRace's ``components/MapView.tsx``): polygons as
 * translucent fills with outlines, lines as strokes, points as circles, over an
 * OpenFreeMap basemap (no key). Hovering a feature lists what it holds; clicking pins
 * that, or picks the feature (``onPick``). A feature whose ``_picked`` property is true is
 * drawn heavier.
 *
 * With ``tiles`` (a layer's PMTiles, ADR-0026), the shapes come from the archive and
 * ``data`` gives what each holds: its features are joined to the tiles' by their
 * ``_place`` property (the tiles' ``location_key``), through feature state, and the
 * tiles' features without one aren't drawn. ``data``'s geometry then only fits the view.
 */

import maplibregl, {
  type GeoJSONSource,
  type LngLatBoundsLike,
  type Map as MlMap,
} from 'maplibre-gl';

import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'react';

import type { LayerTiles } from '@/shared/pmtiles';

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
function paintColor(color: ColorBy | undefined, tiled = false): unknown {
  if (!color) return ACCENT;
  const value = tiled ? ['feature-state', 'value'] : ['get', color.property];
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
const HOVER = ['boolean', ['feature-state', 'hover'], false];
/** Drawn heavier: the picked feature. Tiled features say so in their state. */
const picked = (tiled: boolean) =>
  tiled ? ['boolean', ['feature-state', 'picked'], false] : ['==', ['get', '_picked'], true];
/** A tiled feature is drawn only when ``data`` has it (its state says so). */
const SHOWN = ['boolean', ['feature-state', 'shown'], false];
const visible = (tiled: boolean, opacity: unknown) =>
  tiled ? ['case', SHOWN, opacity, 0] : opacity;
/** The join from a tiled feature to ``data``'s (the tiles carry the key). */
const TILE_KEY = 'location_key';

/** Lines take the colour; polygon outlines stay neutral when colouring by value. */
function lineColor(colorBy: ColorBy | undefined, tiled = false): unknown {
  const color = paintColor(colorBy, tiled);
  return colorBy ? ['case', isLine, color, '#475467'] : color;
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Add the features and their three layers (fill, line, circle) to a loaded style. */
function addData(
  map: MlMap,
  data: FeatureCollection | undefined,
  colorBy: ColorBy | undefined,
  tiles: LayerTiles | null
) {
  const tiled = tiles !== null;
  const color = paintColor(colorBy, tiled) as string;
  const PICKED = picked(tiled);
  if (tiles) {
    map.addSource('features', {
      type: 'vector',
      url: `pmtiles://${tiles.url}`,
      promoteId: TILE_KEY, // ids for state: the join and hover
    });
  } else {
    map.addSource('features', {
      type: 'geojson',
      data: (data ?? EMPTY) as never,
      generateId: true, // ids for hover
    });
  }
  const from = tiles
    ? { source: 'features', 'source-layer': tiles.sourceLayer }
    : { source: 'features' };
  map.addLayer({
    id: 'fill',
    type: 'fill',
    ...from,
    filter: isPolygon as never,
    paint: {
      'fill-color': color,
      'fill-opacity': visible(
        tiled,
        colorBy ? ['case', HOVER, 0.9, 0.72] : ['case', HOVER, 0.35, 0.18]
      ) as never,
    },
  });
  map.addLayer({
    id: 'line',
    type: 'line',
    ...from,
    filter: ['any', isPolygon, isLine] as never,
    paint: {
      'line-color': lineColor(colorBy, tiled) as never,
      'line-width': ['case', PICKED, 3.5, isLine, 2.5, 1] as never,
      'line-opacity': visible(tiled, 1) as never,
    },
  });
  map.addLayer({
    id: 'point',
    type: 'circle',
    ...from,
    filter: isPoint as never,
    paint: {
      'circle-color': color,
      'circle-radius': ['case', PICKED, 8, HOVER, 7, 5] as never,
      'circle-stroke-color': ['case', PICKED, '#12181f', '#ffffff'] as never,
      'circle-stroke-width': ['case', PICKED, 3, 1.5] as never,
      'circle-opacity': visible(tiled, 1) as never,
      'circle-stroke-opacity': visible(tiled, 1) as never,
    },
  });
  if (tiles) setStates(map, data, colorBy, tiles);
}

/** ``data``'s features, by the key that joins them to tiled ones. */
function byPlace(data: FeatureCollection | undefined): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  for (const f of data?.features ?? []) {
    const key = f.properties?._place;
    if (typeof key === 'string' || typeof key === 'number') out.set(String(key), f.properties!);
  }
  return out;
}

/** Tiled features' state from ``data``: which to draw, their value and the picked one. */
function setStates(
  map: MlMap,
  data: FeatureCollection | undefined,
  colorBy: ColorBy | undefined,
  tiles: LayerTiles
) {
  const target = { source: 'features', sourceLayer: tiles.sourceLayer };
  map.removeFeatureState(target);
  for (const [id, props] of byPlace(data)) {
    const value = colorBy ? props[colorBy.property] : undefined;
    map.setFeatureState(
      { ...target, id },
      {
        shown: true,
        value: typeof value === 'number' ? value : null,
        picked: props._picked === true,
      }
    );
  }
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
  tiles = null,
  height = 440,
  colorBy,
  describe = asIs,
  onPick,
}: {
  data?: FeatureCollection;
  /** Draw the shapes from a layer's vector tiles, joined to ``data`` (see above). */
  tiles?: LayerTiles | null;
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
  const tilesRef = useLatest(tiles);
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
      addData(m, dataRef.current, colorRef.current, tilesRef.current);
      m.resize();
    });
    // MapLibre follows the window, not its container: resize with the container too.
    const resized = new ResizeObserver(() => m.resize());
    resized.observe(host.current);
    let hovered: string | number | undefined;
    const tiled = tilesRef.current;
    const target = tiled
      ? { source: 'features', sourceLayer: tiled.sourceLayer }
      : { source: 'features' };
    const layers = ['point', 'line', 'fill'];
    /** The feature under a point, with what it holds (a tiled one's from ``data``; one
     * that ``data`` hasn't isn't drawn, so isn't there). */
    let joined = { data: undefined as FeatureCollection | undefined, by: new Map() };
    const lookup = () => {
      if (joined.data !== dataRef.current)
        joined = { data: dataRef.current, by: byPlace(dataRef.current) };
      return joined.by as Map<string, Record<string, unknown>>;
    };
    const at = (point: maplibregl.PointLike) => {
      const shown = layers.filter((l) => m.getLayer(l));
      for (const f of m.queryRenderedFeatures(point, { layers: shown })) {
        if (!tiled) return { id: f.id, properties: f.properties };
        const props = lookup().get(String(f.properties[TILE_KEY]));
        if (props) return { id: f.id, properties: props };
      }
      return undefined;
    };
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
  }, [colorRef, dataRef, describeRef, pickRef, tilesRef]);

  useEffect(() => {
    const m = map.current;
    if (!m?.getLayer('fill')) return; // not loaded: the load adds it
    const tiled = tilesRef.current;
    if (tiled) setStates(m, data, colorRef.current, tiled);
    else (m.getSource('features') as GeoJSONSource | undefined)?.setData((data ?? EMPTY) as never);
  }, [data, colorRef, tilesRef]);

  useEffect(() => {
    const m = map.current;
    if (!m?.getLayer('fill')) return;
    const tiled = tilesRef.current;
    const color = paintColor(colorBy, tiled !== null);
    m.setPaintProperty('fill', 'fill-color', color as never);
    m.setPaintProperty('point', 'circle-color', color as never);
    m.setPaintProperty('line', 'line-color', lineColor(colorBy, tiled !== null) as never);
    if (tiled) setStates(m, dataRef.current, colorBy, tiled);
  }, [colorBy, dataRef, tilesRef]);

  return (
    <section
      ref={host}
      className="map-view"
      style={{ height }}
      aria-label="Map of the results' places"
    />
  );
}
