import { describe, expect, it } from 'vitest';

import { and, eq, gte, isIn, literal, ne, or } from '../filters';

describe('filters', () => {
  it('quotes values, doubling quotes', () => {
    expect(eq('name', "it's")).toBe("name = 'it''s'");
    expect(literal(1.5)).toBe('1.5');
    expect(literal(true)).toBe('TRUE');
  });

  it('writes null as IS NULL / IS NOT NULL', () => {
    expect(eq('quarter', null)).toBe('quarter IS NULL');
    expect(ne('quarter', null)).toBe('quarter IS NOT NULL');
  });

  it('refuses what is not a column name, and non-finite numbers', () => {
    expect(() => eq("flow = 'all' OR 1", 'x')).toThrow('not a column name');
    expect(() => literal(Number.NaN)).toThrow('not a finite number');
  });

  it('matches nothing for an empty IN', () => {
    expect(isIn('flow', [])).toBe('FALSE');
    expect(isIn('flow', ['all', 'above_q85'])).toBe("flow IN ('all', 'above_q85')");
  });

  it('parenthesizes every part, so OR inside AND keeps its meaning', () => {
    expect(and(or(eq('a', 1), eq('b', 2)), gte('c', 3))).toBe('((a = 1) OR (b = 2)) AND (c >= 3)');
  });

  it('skips empty parts; nothing left is no filter', () => {
    expect(and(undefined, eq('a', 1), false)).toBe('a = 1');
    expect(and(undefined, null)).toBeUndefined();
  });
});
