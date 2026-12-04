import { describe, expect, it } from 'vitest';

import { atLeast, roleIn } from '../access';

const me = (admin = false, viewer = false) => ({
  platform: { admin, viewer, can_create_projects: false },
});

describe('roleIn', () => {
  it('is the membership role in a tenant project', () => {
    expect(roleIn({ kind: 'tenant', my_role: 'write' }, me())).toBe('write');
    expect(roleIn({ kind: 'tenant', my_role: null }, me())).toBeNull();
  });

  it('is read in a system project, member or not', () => {
    expect(roleIn({ kind: 'system', my_role: 'write' }, me())).toBe('read');
    expect(roleIn({ kind: 'system', my_role: null }, me())).toBe('read');
  });

  it("is read in any project for a platform viewer who isn't a member", () => {
    expect(roleIn({ kind: 'tenant', my_role: null }, me(false, true))).toBe('read');
    expect(roleIn({ kind: 'tenant', my_role: 'write' }, me(false, true))).toBe('write');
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
