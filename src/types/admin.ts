export type PlatformRole = 'super_admin' | 'admin' | 'counselor' | 'viewer';

export type AdminPermission =
  | 'users.view'
  | 'users.create'
  | 'users.edit'
  | 'users.disable'
  | 'users.delete'
  | 'admins.view'
  | 'admins.promote'
  | 'admins.demote'
  | 'institutions.view'
  | 'institutions.create'
  | 'institutions.edit'
  | 'institutions.delete'
  | 'analytics.view'
  | 'audit_logs.view'
  | 'settings.manage';

export const ADMIN_PERMISSION_META: Array<{
  key: AdminPermission;
  label: string;
  group: 'Users' | 'Admins' | 'Institutions' | 'Governance';
  description: string;
}> = [
  { key: 'users.view', label: 'View Users', group: 'Users', description: 'Browse user directory and profile metadata' },
  { key: 'users.create', label: 'Create & Invite Users', group: 'Users', description: 'Send secure workspace invitations or provision accounts' },
  { key: 'users.edit', label: 'Edit Users', group: 'Users', description: 'Update user display names, institutions, and permitted roles' },
  { key: 'users.disable', label: 'Disable / Enable Users', group: 'Users', description: 'Suspend accounts and revoke active refresh tokens' },
  { key: 'users.delete', label: 'Delete Users', group: 'Users', description: 'Remove authentication logins while preserving records' },
  { key: 'admins.view', label: 'View Administrators', group: 'Admins', description: 'Inspect administrator accounts and assigned scopes' },
  { key: 'admins.promote', label: 'Promote Administrators', group: 'Admins', description: 'Appoint users to Administrator role (Super Admin only)' },
  { key: 'admins.demote', label: 'Demote Administrators', group: 'Admins', description: 'Remove Administrator privileges (Super Admin only)' },
  { key: 'institutions.view', label: 'View Institutions', group: 'Institutions', description: 'View registered institutions and usage metrics' },
  { key: 'institutions.create', label: 'Create Institutions', group: 'Institutions', description: 'Register new institutions on CounselIQ' },
  { key: 'institutions.edit', label: 'Edit & Deactivate Institutions', group: 'Institutions', description: 'Update details, campuses, and active status' },
  { key: 'institutions.delete', label: 'Remove Institutions', group: 'Institutions', description: 'Archive/remove institutional entities' },
  { key: 'analytics.view', label: 'Platform Overview & Analytics', group: 'Governance', description: 'Access overview statistics and activity totals' },
  { key: 'audit_logs.view', label: 'Audit Logs', group: 'Governance', description: 'Read immutable administrative activity history' },
  { key: 'settings.manage', label: 'Security & Permissions Settings', group: 'Governance', description: 'Configure permission grants and platform security policy' },
];

export interface AuthSessionInfo {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  role: PlatformRole;
  permissions: AdminPermission[];
  institutionId: string | null;
  authTime: number;
  isProtectedInitialSuperAdmin: boolean;
  adminCredentialsConfigured: boolean;
  authState?: 'authorized' | 'pending_approval' | 'onboarding_required' | 'access_denied';
  profileExisted?: boolean;
  statusMessage?: string;
}

export interface ManagedUser {
  uid: string;
  email: string;
  displayName: string;
  role: PlatformRole;
  permissions: AdminPermission[];
  institutionId: string | null;
  institutionName: string | null;
  status: 'active' | 'disabled' | 'deleted';
  emailVerified: boolean;
  createdAt: string | null;
  lastSignInAt: string | null;
  isProtectedInitialSuperAdmin: boolean;
  studentCount?: number;
}

export interface InstitutionRecord {
  id: string;
  name: string;
  code: string;
  campuses: string[];
  contactEmail: string;
  status: 'active' | 'inactive';
  adminUids: string[];
  userCount: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface InvitationRecord {
  id: string;
  email: string;
  name: string;
  institutionId: string | null;
  institutionName: string | null;
  role: PlatformRole;
  permissions: AdminPermission[];
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invitedByUid: string;
  invitedByEmail: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  status: 'success' | 'failure';
  requestId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  timestamp: string;
}

export interface AdminDashboardOverview {
  stats: {
    totalUsers: number;
    activeUsers: number;
    disabledUsers: number;
    totalAdmins: number;
    totalSuperAdmins: number;
    totalInstitutions: number;
    activeInstitutions: number;
    recentUsers7d: number;
    pendingInvitations: number;
  };
  recentActivity: AuditLogEntry[];
  adminCredentialsConfigured: boolean;
  settingsDocExists: boolean;
}

export interface PlatformSecuritySettings {
  requireEmailVerifiedForPrivilege: boolean;
  allowPublicSignup: boolean;
  reauthWindowMinutes: number;
  allowedDomains: string[];
  updatedAt: string | null;
  updatedBy: string | null;
}
