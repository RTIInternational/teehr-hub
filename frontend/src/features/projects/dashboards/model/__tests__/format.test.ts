import { describe, expect, it } from 'vitest';

import { ago, decimalsFor, kindOf, label, show, utc } from '../format';

describe('labels', () => {
  it('humanizes columns and keeps metric names in capitals', () => {
    expect(label('created_at')).toBe('Created');
    expect(label('rows_paired')).toBe('Pairs');
    expect(label('mean_absolute_error')).toBe('Mean absolute error');
    expect(label('rmse')).toBe('RMSE');
    // Results carry canonical names; labels keep the familiar acronym.
    expect(label('root_mean_square_error_skill')).toBe('RMSE skill');
    expect(label('kling_gupta_efficiency_mod1_q05')).toBe('KGE 2012 q05');
    expect(label('nash_sutcliffe_efficiency_log')).toBe('NSE log');
    expect(label('rmse_skill')).toBe('RMSE skill');
    expect(label('mape_q97_5')).toBe('MAPE q97.5');
    expect(label('mape_q05')).toBe('MAPE q05');
    expect(label('dm_p_value')).toBe('DM p value');
  });
});

describe('kinds and values', () => {
  it('judges columns from their values', () => {
    expect(kindOf('count', [1, 2, 3])).toBe('int');
    expect(kindOf('rmse', [1.5, 2])).toBe('float');
    expect(kindOf('ptid', [61757])).toBe('id');
    expect(kindOf('created_at', ['2026-10-20T19:59:00.405396Z'])).toBe('datetime');
    expect(
      kindOf('spec_hash', ['89335afeb74ff6eee408aa4b1a5c0d264305972a19c35e6f831693146046d2cc'])
    ).toBe('hash');
    expect(kindOf('name', ['a', null])).toBe('text');
    expect(kindOf('x', [null, ''])).toBe('empty');
  });

  it('formats numbers per column', () => {
    expect(show('count', 426552, 'int').text).toBe('426,552');
    expect(decimalsFor([9.71741, 1.96515, 14.0558])).toBe(3);
    expect(decimalsFor([626.055, 1100.66])).toBe(1);
    expect(decimalsFor([0.0123])).toBe(5);
    const v = show('mape', 9.71741, 'float', 3);
    expect([v.text, v.title, v.numeric]).toEqual(['9.717', '9.71741', true]);
    expect(show('ptid', 61757, 'id').text).toBe('61757');
  });

  it('formats times in UTC, recent ones relative', () => {
    expect(utc('2026-10-20T19:59:00.405396Z')).toBe('2026-10-20 19:59');
    expect(utc('2026-10-20T19:59:30Z')).toBe('2026-10-20 19:59:30');
    const now = new Date('2026-10-20T22:00:00Z');
    expect(ago('2026-10-20T19:59:00Z', now)).toBe('2 h ago');
    expect(ago('2026-10-20T21:58:00Z', now)).toBe('2 min ago');
    expect(ago('2026-09-02T00:00:00Z', now)).toBe('Sep 2');
    expect(show('value_time', '2026-10-20T19:00:00Z', 'datetime').title).toBe(
      '2026-10-20T19:00:00Z'
    );
  });

  it('shortens hashes and long text, keeping the full value', () => {
    const h = show('spec_hash', '89335afeb74ff6eee408aa4b1a5c0d26', 'hash');
    expect([h.text, h.mono]).toEqual(['89335afeb7', true]);
    const long = show('extent', 'POLYGON ((' + '1 2, '.repeat(40) + '))', 'text');
    expect(long.text.endsWith('…')).toBe(true);
    expect(long.title?.startsWith('POLYGON')).toBe(true);
  });
});
