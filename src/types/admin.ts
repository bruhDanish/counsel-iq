export type PlatformRole = 'super_admin' | 'admin' | 'lead' | 'counselor' | 'viewer';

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
  | 'centers.view'
  | 'centers.create'
  | 'centers.edit'
  | 'centers.delete'
  | 'leads.view_center'
  | 'leads.create'
  | 'leads.edit'
  | 'tasks.view_center'
  | 'tasks.assign'
  | 'tasks.manage'
  | 'analytics.view'
  | 'audit_logs.view'
  | 'settings.manage';

export const ADMIN_PERMISSION_META: Array<{
  key: AdminPermission;
  label: string;
  group: 'Users' | 'Admins' | 'Institutions' | 'Centers' | 'Workspace' | 'Governance';
  description: string;
}> = [
  { key: 'users.view', label: 'View Users', group: 'Users', description: 'Browse user directory and profile metadata' },
  { key: 'users.create', label: 'Create & Invite Users', group: 'Users', description: 'Provision accounts and send secure workspace invitations' },
  { key: 'users.edit', label: 'Edit Users', group: 'Users', description: 'Update user display names, centers, and permitted roles' },
  { key: 'users.disable', label: 'Disable / Enable Users', group: 'Users', description: 'Suspend accounts and revoke active refresh tokens' },
  { key: 'users.delete', label: 'Delete Users', group: 'Users', description: 'Remove authentication logins while preserving records' },
  { key: 'admins.view', label: 'View Administrators', group: 'Admins', description: 'Inspect administrator accounts and assigned scopes' },
  { key: 'admins.promote', label: 'Promote Administrators', group: 'Admins', description: 'Appoint users to Administrator role (Super Admin only)' },
  { key: 'admins.demote', label: 'Demote Administrators', group: 'Admins', description: 'Remove Administrator privileges (Super Admin only)' },
  { key: 'institutions.view', label: 'View Institutions', group: 'Institutions', description: 'View registered institutions and usage metrics' },
  { key: 'institutions.create', label: 'Create Institutions', group: 'Institutions', description: 'Register new institutions on CounselIQ' },
  { key: 'institutions.edit', label: 'Edit & Deactivate Institutions', group: 'Institutions', description: 'Update details, campuses, and active status' },
  { key: 'institutions.delete', label: 'Remove Institutions', group: 'Institutions', description: 'Archive/remove institutional entities' },
  { key: 'centers.view', label: 'View Centers', group: 'Centers', description: 'View assigned counseling centers and directories' },
  { key: 'centers.create', label: 'Create Centers', group: 'Centers', description: 'Create new counseling centers (Super Admin only)' },
  { key: 'centers.edit', label: 'Edit Centers', group: 'Centers', description: 'Update center metadata and activate/deactivate centers' },
  { key: 'centers.delete', label: 'Archive Centers', group: 'Centers', description: 'Archive unused counseling centers (Super Admin only)' },
  { key: 'leads.view_center', label: 'View Center Leads', group: 'Workspace', description: 'View all leads and calls within assigned centers' },
  { key: 'leads.create', label: 'Create Leads', group: 'Workspace', description: 'Create new student/enquiry leads inside permitted centers' },
  { key: 'leads.edit', label: 'Edit Leads', group: 'Workspace', description: 'Update student dossiers and assigned counselor' },
  { key: 'tasks.view_center', label: 'View Center Tasks', group: 'Workspace', description: 'View tasks across assigned counseling centers' },
  { key: 'tasks.assign', label: 'Assign Tasks', group: 'Workspace', description: 'Assign and reassign tasks to counselors in permitted centers' },
  { key: 'tasks.manage', label: 'Manage Own Tasks', group: 'Workspace', description: 'Update task status and progress on assigned tasks' },
  { key: 'analytics.view', label: 'Overview & Analytics', group: 'Governance', description: 'Access overview statistics and center analytics' },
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
  centerIds: string[];
  primaryCenterId: string | null;
  designation?: string;
  phone?: string;
  teamLeadUid?: string | null;
  teamLeadName?: string | null;
  mustChangePassword?: boolean;
  authTime: number;
  isProtectedInitialSuperAdmin: boolean;
  adminCredentialsConfigured: boolean;
  authState?:
    | 'authorized'
    | 'password_change_required'
    | 'pending_approval'
    | 'onboarding_required'
    | 'access_denied';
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
  centerIds: string[];
  centerNames?: string[];
  primaryCenterId: string | null;
  designation?: string;
  phone?: string;
  teamLeadUid?: string | null;
  teamLeadName?: string | null;
  mustChangePassword?: boolean;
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
  centerIds: string[];
  centerNames?: string[];
  designation?: string;
  teamLeadUid?: string | null;
  teamLeadName?: string | null;
  role: PlatformRole;
  permissions: AdminPermission[];
  status: 'pending' | 'sent' | 'accepted' | 'revoked' | 'expired';
  emailDeliveryStatus?: 'sent' | 'not_configured' | 'failed';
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

export interface PlatformSecuritySettings {
  requireEmailVerifiedForPrivilege: boolean;
  allowPublicSignup: boolean;
  reauthWindowMinutes: number;
  allowedDomains: string[];
  updatedAt: string | null;
  updatedBy: string | null;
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
    totalCenters: number;
    activeCenters: number;
    recentUsers7d: number;
    pendingInvitations: number;
  };
  recentActivity: AuditLogEntry[];
  settingsDocExists: boolean;
}
