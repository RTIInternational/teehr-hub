/**
 * What the signed-in user may do in a project, from the API alone: their role there
 * (`my_role`) and whether they're a platform admin (`/v1/me`). Nothing here names a
 * Keycloak role, so opening the platform to more people is control-plane config only.
 *
 * The API still decides every request; this only hides what would be refused.
 */

import type { components } from '@/shared/v1';

export type Role = components['schemas']['Role'];
export type Project = components['schemas']['ProjectOut'];
export type Me = components['schemas']['MeOut'];

const RANK: Record<Role, number> = { read: 1, write: 2, admin: 3 };

/**
 * The user's effective role in `project`: admin everywhere for a platform admin; at
 * most read in a system project (`public`, `platform`), which only platform admins
 * manage; else their membership role (null: none).
 *
 * @example
 * roleIn({ kind: 'tenant', my_role: 'write' }, me)  // 'write'
 */
export function roleIn(
  project: Pick<Project, 'kind' | 'my_role'>,
  me: Pick<Me, 'platform'> | undefined
): Role | null {
  if (me?.platform.admin) return 'admin';
  const role = project.my_role ?? null;
  if (project.kind === 'system' && role) return 'read';
  return role;
}

/** Whether `role` is at least `min`. */
export const atLeast = (role: Role | null | undefined, min: Role): boolean =>
  role != null && RANK[role] >= RANK[min];
