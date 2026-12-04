import { describe, expect, it } from 'vitest';

import { atLeast, metadataOnly, roleIn } from '../access';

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

  it("is none for a platform viewer who isn't a member", () => {
    expect(roleIn({ kind: 'tenant', my_role: null }, me(false, true))).toBeNull();
    expect(roleIn({ kind: 'tenant', my_role: 'write' }, me(false, true))).toBe('write');
  });

  it('is admin everywhere for a platform admin', () => {
    expect(roleIn({ kind: 'system', my_role: null }, me(true))).toBe('admin');
    expect(roleIn({ kind: 'tenant', my_role: 'read' }, me(true))).toBe('admin');
  });
});

describe('metadataOnly', () => {
  it('is a platform viewer outside their projects', () => {
    expect(metadataOnly({ kind: 'tenant', my_role: null }, me(false, true))).toBe(true);
    expect(metadataOnly({ kind: 'tenant', my_role: 'read' }, me(false, true))).toBe(false);
    expect(metadataOnly({ kind: 'system', my_role: null }, me(false, true))).toBe(false);
    expect(metadataOnly({ kind: 'tenant', my_role: null }, me())).toBe(false);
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
