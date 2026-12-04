import { describe, expect, it } from 'vitest';

import { atLeast, roleIn } from '../access';

const me = (admin = false) => ({
  platform: { admin, viewer: false, can_create_projects: false },
});

describe('roleIn', () => {
  it('is the membership role in a tenant project', () => {
    expect(roleIn({ kind: 'tenant', my_role: 'write' }, me())).toBe('write');
    expect(roleIn({ kind: 'tenant', my_role: null }, me())).toBeNull();
  });

  it('is at most read in a system project', () => {
    expect(roleIn({ kind: 'system', my_role: 'write' }, me())).toBe('read');
  });

  it('is admin everywhere for a platform admin', () => {
    expect(roleIn({ kind: 'system', my_role: null }, me(true))).toBe('admin');
    expect(roleIn({ kind: 'tenant', my_role: 'read' }, me(true))).toBe('admin');
  });
});

describe('atLeast', () => {
  it('ranks read < write < admin', () => {
    expect(atLeast('write', 'read')).toBe(true);
    expect(atLeast('write', 'write')).toBe(true);
    expect(atLeast('write', 'admin')).toBe(false);
    expect(atLeast(null, 'read')).toBe(false);
  });
});
