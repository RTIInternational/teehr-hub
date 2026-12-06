import { describe, expect, it } from 'vitest';

import { freeName } from '../naming';

describe('freeName', () => {
  it('keeps a free name and numbers a taken one', () => {
    expect(freeName('skill', new Set())).toBe('skill');
    expect(freeName('skill', new Set(['skill']))).toBe('skill_2');
    expect(freeName('skill', new Set(['skill', 'skill_2']))).toBe('skill_3');
  });
});
