import { auth } from '../lib/firebase';
import type {
  AdminDashboardOverview,
  AdminPermission,
  AuditLogEntry,
  AuthSessionInfo,
  InstitutionRecord,
  InvitationRecord,
  ManagedUser,
  PlatformRole,
  PlatformSecuritySettings,
} from '../types/admin';

export class AdminApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function getBearerToken(forceRefresh = false): Promise<string> {
  const user = auth?.currentUser;
  if (!user) {
    throw new AdminApiError(401, 'Authentication required. Please sign in.', 'AUTH_REQUIRED');
  }
  return user.getIdToken(forceRefresh);
}

async function requestAdminJson<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  if (!url.startsWith('/api/')) {
    throw new AdminApiError(400, 'Blocked request to non-internal endpoint.');
  }

  const method = options.method ?? 'GET';
  const send = async (token: string) => {
    const controller = options.signal ? null : new AbortController();
    const timer = controller
      ? window.setTimeout(() => controller.abort(new Error('Request timed out.')), 20_000)
      : undefined;
    try {
      return await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: options.signal ?? controller?.signal,
      });
    } catch (err) {
      if (controller?.signal.aborted) {
        throw new AdminApiError(504, 'Server request timed out. Please retry shortly.', 'CLIENT_TIMEOUT');
      }
      throw err;
    } finally {
      if (timer !== undefined) window.clearTimeout(timer);
    }
  };

  let token = await getBearerToken(false);
  let res = await send(token);

  if (res.status === 401 && !options.signal?.aborted) {
    token = await getBearerToken(true);
    res = await send(token);
  }

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      payload?.error || `Request failed with status ${res.status}`,
      payload?.code
    );
  }
  return payload as T;
}

function normalizeManagedUser(u: ManagedUser): ManagedUser {
  return {
    ...u,
    permissions: Array.isArray(u.permissions) ? u.permissions : [],
    centerIds: Array.isArray(u.centerIds) ? u.centerIds : [],
    centerNames: Array.isArray(u.centerNames) ? u.centerNames : [],
  };
}

export async function fetchAuthSession(): Promise<AuthSessionInfo> {
  const session = await requestAdminJson<AuthSessionInfo>('/api/auth/session');
  return {
    ...session,
    permissions: Array.isArray(session.permissions) ? session.permissions : [],
    centerIds: Array.isArray(session.centerIds) ? session.centerIds : [],
  };
}

export async function completeAccountActivation(): Promise<{
  activated: boolean;
  session: AuthSessionInfo;
}> {
  const res = await requestAdminJson<{
    activated: boolean;
    session: AuthSessionInfo;
  }>('/api/auth/complete-activation', {
    method: 'POST',
  });
  return {
    ...res,
    session: {
      ...res.session,
      permissions: Array.isArray(res.session?.permissions) ? res.session.permissions : [],
      centerIds: Array.isArray(res.session?.centerIds) ? res.session.centerIds : [],
    },
  };
}

export function acceptInvitation(token: string) {
  return requestAdminJson<{
    role: PlatformRole;
    permissions: AdminPermission[];
    institutionId: string | null;
    acceptedAt: string;
  }>('/api/invitations/accept', {
    method: 'POST',
    body: { token },
  });
}

export function fetchAdminOverview(): Promise<AdminDashboardOverview> {
  return requestAdminJson<AdminDashboardOverview>('/api/admin/dashboard');
}

export async function fetchManagedUsers(): Promise<ManagedUser[]> {
  const res = await requestAdminJson<{ users?: ManagedUser[] }>('/api/admin/users');
  if (!res || !Array.isArray(res.users)) {
    throw new AdminApiError(502, 'Unexpected users payload from server.', 'INVALID_PAYLOAD');
  }
  return res.users.map(normalizeManagedUser);
}

export async function fetchManagedUserDetail(uid: string): Promise<ManagedUser> {
  const res = await requestAdminJson<{ user: ManagedUser }>(
    `/api/admin/users/${encodeURIComponent(uid)}`
  );
  return normalizeManagedUser(res.user);
}

export function createManagedUserOrInvite(params: {
  name: string;
  email: string;
  temporaryPassword?: string;
  institutionId: string | null;
  centerIds?: string[];
  primaryCenterId?: string | null;
  designation?: string;
  phone?: string;
  teamLeadUid?: string | null;
  role: PlatformRole;
  permissions?: AdminPermission[];
  provisionMethod: 'invite' | 'direct';
}) {
  return requestAdminJson<{
    invitationId: string;
    uid: string | null;
    inviteUrl: string | null;
    expiresAt: string;
    status: string;
    emailDeliveryStatus?: 'sent' | 'not_configured' | 'failed';
    activationUrl?: string | null;
  }>('/api/admin/users', {
    method: 'POST',
    body: params,
  });
}

export async function updateManagedUser(
  uid: string,
  patch: {
    displayName?: string;
    institutionId?: string | null;
    centerIds?: string[];
    primaryCenterId?: string | null;
    designation?: string;
    phone?: string;
    teamLeadUid?: string | null;
    role?: PlatformRole;
    status?: 'active' | 'disabled';
  }
): Promise<ManagedUser> {
  const res = await requestAdminJson<{ user: ManagedUser }>(
    `/api/admin/users/${encodeURIComponent(uid)}`,
    {
      method: 'PATCH',
      body: patch,
    }
  );
  return res.user;
}

export async function assignCounselorTeamLead(
  uid: string,
  teamLeadUid: string | null
): Promise<ManagedUser> {
  const res = await requestAdminJson<{ user: ManagedUser }>(
    `/api/admin/users/${encodeURIComponent(uid)}/team-lead`,
    {
      method: 'PATCH',
      body: { teamLeadUid },
    }
  );
  return res.user;
}

export async function setManagedUserDisabled(
  uid: string,
  disabled: boolean
): Promise<ManagedUser> {
  const res = await requestAdminJson<{ user: ManagedUser }>(
    `/api/admin/users/${encodeURIComponent(uid)}/${disabled ? 'disable' : 'enable'}`,
    { method: 'POST' }
  );
  return res.user;
}

export function deleteManagedUser(
  uid: string,
  params: { confirmEmail: string; reassignToUid?: string | null }
) {
  return requestAdminJson<{
    uid: string;
    deleted: boolean;
    studentDataRetained: boolean;
    reassignedDocuments: number;
  }>(`/api/admin/users/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
    body: params,
  });
}

export async function promoteUserAdmin(
  uid: string,
  params: {
    role: 'admin' | 'super_admin';
    permissions?: AdminPermission[];
    institutionId?: string | null;
    reason?: string;
  }
): Promise<ManagedUser> {
  const res = await requestAdminJson<{ user: ManagedUser }>(
    `/api/admin/users/${encodeURIComponent(uid)}/promote`,
    {
      method: 'POST',
      body: params,
    }
  );
  return res.user;
}

export async function demoteUserAdmin(
  uid: string,
  params: {
    nextRole: 'lead' | 'counselor' | 'viewer';
    revokeTokens: boolean;
    reason?: string;
  }
): Promise<ManagedUser> {
  const res = await requestAdminJson<{ user: ManagedUser }>(
    `/api/admin/users/${encodeURIComponent(uid)}/demote`,
    {
      method: 'POST',
      body: params,
    }
  );
  return res.user;
}

export async function updateAdminUserPermissions(
  uid: string,
  permissions: AdminPermission[]
): Promise<ManagedUser> {
  const res = await requestAdminJson<{ user: ManagedUser }>(
    `/api/admin/users/${encodeURIComponent(uid)}/permissions`,
    {
      method: 'PATCH',
      body: { permissions },
    }
  );
  return res.user;
}

export async function fetchInstitutions(): Promise<InstitutionRecord[]> {
  const res = await requestAdminJson<{ institutions?: InstitutionRecord[] }>('/api/admin/institutions');
  if (!res || !Array.isArray(res.institutions)) {
    throw new AdminApiError(502, 'Unexpected institutions payload from server.', 'INVALID_PAYLOAD');
  }
  return res.institutions.map((inst) => ({
    ...inst,
    campuses: Array.isArray(inst.campuses) ? inst.campuses : [],
    adminUids: Array.isArray(inst.adminUids) ? inst.adminUids : [],
  }));
}

export async function createInstitutionRecord(params: {
  name: string;
  code: string;
  campuses: string[];
  contactEmail?: string;
  adminUids?: string[];
}): Promise<InstitutionRecord> {
  const res = await requestAdminJson<{ institution: InstitutionRecord }>('/api/admin/institutions', {
    method: 'POST',
    body: params,
  });
  return res.institution;
}

export async function updateInstitutionRecord(
  id: string,
  patch: {
    name?: string;
    code?: string;
    campuses?: string[];
    contactEmail?: string;
    status?: 'active' | 'inactive';
    adminUids?: string[];
  }
): Promise<InstitutionRecord> {
  const res = await requestAdminJson<{ institution: InstitutionRecord }>(
    `/api/admin/institutions/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: patch,
    }
  );
  return res.institution;
}

export async function fetchInvitations(): Promise<InvitationRecord[]> {
  const res = await requestAdminJson<{ invitations?: InvitationRecord[] }>('/api/admin/invitations');
  if (!res || !Array.isArray(res.invitations)) {
    throw new AdminApiError(502, 'Unexpected invitations payload from server.', 'INVALID_PAYLOAD');
  }
  return res.invitations.map((inv) => ({
    ...inv,
    permissions: Array.isArray(inv.permissions) ? inv.permissions : [],
    centerIds: Array.isArray(inv.centerIds) ? inv.centerIds : [],
  }));
}

export function createInvitationRecord(params: {
  name: string;
  email: string;
  institutionId: string | null;
  role: PlatformRole;
  permissions?: AdminPermission[];
  expiresInDays?: number;
}) {
  return requestAdminJson<{
    invitationId: string;
    inviteUrl: string;
    expiresAt: string;
    status: string;
  }>('/api/admin/invitations', {
    method: 'POST',
    body: params,
  });
}

export function resendInvitationRecord(id: string) {
  return requestAdminJson<{ id: string; inviteUrl: string; expiresAt: string }>(
    `/api/admin/invitations/${encodeURIComponent(id)}/resend`,
    { method: 'POST' }
  );
}

export function revokeInvitationRecord(id: string) {
  return requestAdminJson<{ id: string; status: 'revoked' }>(
    `/api/admin/invitations/${encodeURIComponent(id)}/revoke`,
    { method: 'POST' }
  );
}

export async function fetchAuditLogs(limit = 100): Promise<AuditLogEntry[]> {
  const res = await requestAdminJson<{ logs?: AuditLogEntry[] }>(
    `/api/admin/audit-logs?limit=${encodeURIComponent(String(limit))}`
  );
  return Array.isArray(res?.logs) ? res.logs : [];
}

export async function fetchPlatformSecuritySettings(): Promise<PlatformSecuritySettings> {
  const res = await requestAdminJson<{ settings: PlatformSecuritySettings }>('/api/admin/settings');
  return res.settings;
}

export async function savePlatformSecuritySettings(
  patch: Partial<PlatformSecuritySettings>
): Promise<PlatformSecuritySettings> {
  const res = await requestAdminJson<{ settings: PlatformSecuritySettings }>('/api/admin/settings', {
    method: 'PATCH',
    body: patch,
  });
  return res.settings;
}
