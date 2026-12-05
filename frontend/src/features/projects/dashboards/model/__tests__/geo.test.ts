import { describe, expect, it } from 'vitest';

import { bounds, type FeatureCollection } from '../geo';

const fc = (geometries: { type: string; coordinates: unknown }[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: geometries.map((geometry) => ({ type: 'Feature', geometry, properties: {} })),
});

describe('bounds', () => {
  it('covers points, lines and polygons at any nesting', () => {
    expect(
      bounds(
        fc([
          { type: 'Point', coordinates: [-77.4, 38.8] },
          {
            type: 'LineString',
            coordinates: [
              [-80, 37],
              [-79, 36.5],
            ],
          },
          {
            type: 'MultiPolygon',
            coordinates: [
              [
                [
                  [-76, 39],
                  [-75, 39],
                  [-75, 40],
                  [-76, 39],
                ],
              ],
            ],
          },
        ])
      )
    ).toEqual([-80, 36.5, -75, 40]);
  });
  it('is null with nothing to fit', () => {
    expect(bounds(fc([]))).toBeNull();
    expect(
      bounds({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: null, properties: null }],
      })
    ).toBeNull();
  });
});
