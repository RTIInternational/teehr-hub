import { describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/pmtiles', () => ({ layerTiles: vi.fn() }));

import { bboxGeometry } from '../locations';

describe('bboxGeometry', () => {
  it('is a polygon of the bounds', () => {
    const g = bboxGeometry({ bbox_xmin: -78, bbox_ymin: 38, bbox_xmax: -77, bbox_ymax: 39 });
    expect(g).toEqual({
      type: 'Polygon',
      coordinates: [
        [
          [-78, 38],
          [-77, 38],
          [-77, 39],
          [-78, 39],
          [-78, 38],
        ],
      ],
    });
  });

  it('is a point when the bounds are one', () => {
    const g = bboxGeometry({ bbox_xmin: -77, bbox_ymin: 38, bbox_xmax: -77, bbox_ymax: 38 });
    expect(g).toEqual({ type: 'Point', coordinates: [-77, 38] });
  });

  it('is null without bounds', () => {
    expect(bboxGeometry({ bbox_xmin: null, bbox_ymin: 38, bbox_xmax: -77, bbox_ymax: 39 })).toBe(
      null
    );
  });
});
