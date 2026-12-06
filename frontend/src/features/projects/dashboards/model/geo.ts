/** GeoJSON helpers for maps, independent of the map library. */

export interface FeatureCollection {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    id?: string | number | null;
    geometry: { type: string; coordinates: unknown } | null;
    properties: Record<string, unknown> | null;
  }[];
}

/** West, south, east, north of every coordinate in the collection (null when empty). */
export function bounds(fc: FeatureCollection): [number, number, number, number] | null {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c: unknown) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number' && typeof c[1] === 'number') {
      [w, s, e, n] = [Math.min(w, c[0]), Math.min(s, c[1]), Math.max(e, c[0]), Math.max(n, c[1])];
      return;
    }
    c.forEach(walk);
  };
  for (const f of fc.features) walk(f.geometry?.coordinates);
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

/** A geometry, briefly: its type and the start of its coordinates (for tables). */
export function shortGeometry(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const g = value as { type?: string; coordinates?: unknown };
  const coords = JSON.stringify(g.coordinates ?? '');
  return `${g.type ?? ''} ${coords.length > 40 ? coords.slice(0, 40) + '…' : coords}`;
}
