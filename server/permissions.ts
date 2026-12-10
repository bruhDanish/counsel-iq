export type PlatformRole = 'super_admin' | 'admin' | 'counselor' | 'viewer';

export const ALL_PERMISSIONS = [
  'users.view',
  'users.create',
  'users.edit',
  'users.disable',
  'users.delete',
  'admins.view',
  'admins.promote',
  'admins.demote',
  'institutions.view',
  'institutions.create',
  'institutions.edit',
  'institutions.delete',
  'analytics.view',
  'audit_logs.view',
  'settings.manage',
] as const;

export type AdminPermission = (typeof ALL_PERMISSIONS)[number];

export const PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export const ROLE_DEFAULT_PERMISSIONS: Record<PlatformRole, AdminPermission[]> = {
  super_admin: [...ALL_PERMISSIONS],
  admin: [
    'users.view',
    'users.create',
    'users.edit',
    'users.disable',
    'institutions.view',
    'analytics.view',
    'audit_logs.view',
  ],
  counselor: [],
  viewer: [],
};

export const INITIAL_SUPER_ADMIN_EMAIL = 'syedd924@gmail.com';

export function normalizeRole(raw: unknown): PlatformRole {
  if (typeof raw !== 'string') return 'counselor';
  const normalized = raw.trim().toLowerCase();
  if (
    normalized === 'super_admin' ||
    normalized === 'admin' ||
    normalized === 'counselor' ||
    normalized === 'viewer'
  ) {
    return normalized;
  }
  return 'counselor';
}

export function isAdminRole(role: PlatformRole): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function sanitizePermissions(input: unknown, role: PlatformRole): AdminPermission[] {
  if (role === 'super_admin') {
    return [...ALL_PERMISSIONS];
  }
  if (role !== 'admin') {
    return [];
  }
  if (!Array.isArray(input)) {
    return [...ROLE_DEFAULT_PERMISSIONS.admin];
  }
  const unique = new Set<AdminPermission>();
  for (const item of input) {
    if (typeof item === 'string' && PERMISSION_SET.has(item)) {
      unique.add(item as AdminPermission);
    }
  }
  return Array.from(unique);
}

export function hasPermission(
  role: PlatformRole,
  grantedPermissions: readonly string[],
  required: AdminPermission
): boolean {
  if (role === 'super_admin') return true;
  if (role !== 'admin') return false;
  return grantedPermissions.includes(required);
}

export function isSubsetOfPermissions(
  requested: readonly AdminPermission[],
  actorRole: PlatformRole,
  actorPermissions: readonly AdminPermission[]
): boolean {
  if (actorRole === 'super_admin') return true;
  if (actorRole !== 'admin') return false;
  const allowed = new Set(actorPermissions);
  return requested.every((perm) => allowed.has(perm));
}
