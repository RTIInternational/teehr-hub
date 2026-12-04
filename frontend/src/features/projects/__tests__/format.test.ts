import { describe, expect, it } from 'vitest';

import { shortId, took } from '../format';

describe('took', () => {
  it('reads as seconds, minutes or hours', () => {
    expect(took('2026-12-03T09:10:00Z', '2026-12-03T09:10:48Z')).toBe('48s');
    expect(took('2026-12-03T09:10:00Z', '2026-12-03T09:13:12Z')).toBe('3m 12s');
    expect(took('2026-12-03T09:10:00Z', '2026-12-03T11:15:00Z')).toBe('2h 5m');
  });

  it('is a dash before it started', () => {
    expect(took(null)).toBe('—');
  });
});

describe('shortId', () => {
  it('keeps the first 8 characters', () => {
    expect(shortId('7f3a9c21-1111-2222-3333-444455556666')).toBe('7f3a9c21');
  });
});
