export type PlatformRole = 'super_admin' | 'admin' | 'lead' | 'counselor' | 'viewer';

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
  'centers.view',
  'centers.create',
  'centers.edit',
  'centers.delete',
  'leads.view_center',
  'leads.create',
  'leads.edit',
  'tasks.view_center',
  'tasks.assign',
  'tasks.manage',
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
    'centers.view',
    'centers.edit',
    'leads.view_center',
    'leads.create',
    'leads.edit',
    'tasks.view_center',
    'tasks.assign',
    'tasks.manage',
    'analytics.view',
    'audit_logs.view',
  ],
  lead: [
    'centers.view',
    'leads.view_center',
    'leads.create',
    'leads.edit',
    'tasks.view_center',
    'tasks.assign',
    'tasks.manage',
    'analytics.view',
  ],
  counselor: ['centers.view', 'leads.create', 'tasks.manage'],
  viewer: [],
};

export const INITIAL_SUPER_ADMIN_EMAIL = 'syedd924@gmail.com';

export interface SeedCenterDef {
  id: string;
  code: string;
  name: string;
  location: string;
  description: string;
  contactEmail: string;
  contactPhone: string;
}

export const DEFAULT_SEED_CENTERS: SeedCenterDef[] = [
  {
    id: 'ctr_bengaluru',
    code: 'BLR',
    name: 'Bengaluru',
    location: 'Bengaluru Tech Park Campus, Whitefield',
    description: 'Postgraduate Management, FinTech, and Cloud Computing Admissions Centre.',
    contactEmail: 'bengaluru-admissions@counseliq.edu',
    contactPhone: '+91 80 4120 8800',
  },
  {
    id: 'ctr_lucknow',
    code: 'LKO',
    name: 'Lucknow',
    location: 'Lucknow Innovation Campus, Gomti Nagar',
    description: 'Undergraduate BBA Digital Business, Design, and Management Admissions Centre.',
    contactEmail: 'lucknow-admissions@counseliq.edu',
    contactPhone: '+91 522 409 7700',
  },
  {
    id: 'ctr_noida',
    code: 'NOI',
    name: 'Noida',
    location: 'Noida Sector 62 Academic Campus',
    description: 'B.Tech Computer Science, Lateral Entry, and Engineering Admissions Centre.',
    contactEmail: 'noida-admissions@counseliq.edu',
    contactPhone: '+91 120 488 6600',
  },
  {
    id: 'ctr_pune',
    code: 'PUN',
    name: 'Pune',
    location: 'Pune Residential Campus, Hinjewadi Phase II',
    description: 'B.Tech AI & Data Science and Product Design Residential Admissions Centre.',
    contactEmail: 'pune-admissions@counseliq.edu',
    contactPhone: '+91 20 6712 5500',
  },
];

export const DEFAULT_CENTER_IDS = DEFAULT_SEED_CENTERS.map((c) => c.id);

export function campusNameToCenterId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!s) return 'ctr_noida';
  if (s.startsWith('ctr_')) return s;
  if (s === 'bengaluru' || s === 'blr') return 'ctr_bengaluru';
  if (s === 'lucknow' || s === 'lko') return 'ctr_lucknow';
  if (s === 'noida' || s === 'noi' || s === 'delhi ncr') return 'ctr_noida';
  if (s === 'pune' || s === 'pun') return 'ctr_pune';
  return `ctr_${s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'noida'}`;
}

export function centerIdToDisplayName(centerId: string): string {
  const match = DEFAULT_SEED_CENTERS.find((c) => c.id === centerId);
  if (match) return match.name;
  return centerId.replace(/^ctr_/, '').replace(/_/g, ' ');
}

export function normalizeRole(raw: unknown): PlatformRole {
  if (typeof raw !== 'string') return 'counselor';
  const normalized = raw.trim().toLowerCase();
  if (
    normalized === 'super_admin' ||
    normalized === 'admin' ||
    normalized === 'lead' ||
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
  if (role === 'viewer') {
    return [];
  }
  if (!Array.isArray(input)) {
    return [...ROLE_DEFAULT_PERMISSIONS[role]];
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
  if (role === 'viewer') return false;
  if (grantedPermissions.length > 0) {
    return grantedPermissions.includes(required);
  }
  return ROLE_DEFAULT_PERMISSIONS[role]?.includes(required) ?? false;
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
