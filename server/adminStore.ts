import crypto from 'crypto';
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { Request } from 'express';
import {
  getFirebaseAdminApp,
  hasAdminServiceAccountCredentials,
  type AuthenticatedUser,
} from './auth.js';
import {
  ALL_PERMISSIONS,
  INITIAL_SUPER_ADMIN_EMAIL,
  ROLE_DEFAULT_PERMISSIONS,
  isSubsetOfPermissions,
  normalizeRole,
  sanitizePermissions,
  type AdminPermission,
  type PlatformRole,
} from './permissions.js';

export class AdminOperationError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface ManagedUserDto {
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

export interface InstitutionDto {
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

export interface InvitationDto {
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

export interface AuditLogDto {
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

export interface PlatformSecuritySettingsDto {
  requireEmailVerifiedForPrivilege: boolean;
  allowPublicSignup: boolean;
  reauthWindowMinutes: number;
  allowedDomains: string[];
  updatedAt: string | null;
  updatedBy: string | null;
}

function requireAdminServices(): {
  auth: ReturnType<typeof getAuth>;
  db: Firestore;
} {
  if (!hasAdminServiceAccountCredentials()) {
    throw new AdminOperationError(
      503,
      'ADMIN_CREDENTIALS_MISSING',
      'Firebase Admin service account credentials (FIREBASE_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS) are not configured on the server.'
    );
  }
  const app = getFirebaseAdminApp();
  return {
    auth: getAuth(app),
    db: getFirestore(app),
  };
}

function isoOrNull(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toISOString();
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

export function hashInvitationToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

function buildPublicAppUrl(req?: Request): string {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  const railway = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
  if (railway) {
    return `https://${railway}`;
  }
  const host = req?.headers.host;
  if (host) {
    const proto = req?.protocol === 'https' || process.env.NODE_ENV === 'production' ? 'https' : 'http';
    return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}

export async function writeAuditLog(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  targetLabel?: string;
  status: 'success' | 'failure';
  requestId?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}): Promise<void> {
  if (!hasAdminServiceAccountCredentials()) return;
  try {
    const { db } = requireAdminServices();
    await db.collection('auditLogs').add({
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      targetLabel: params.targetLabel ?? params.targetId,
      status: params.status,
      requestId: params.requestId ?? 'n/a',
      before: params.before ?? null,
      after: params.after ?? null,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[Audit] Failed to record audit log:', err instanceof Error ? err.message : 'unknown');
  }
}

function mergeManagedUser(
  authUser: UserRecord | null,
  dbData: Record<string, unknown> | null,
  institutionNameMap: Map<string, string>
): ManagedUserDto {
  const uid = authUser?.uid ?? String(dbData?.uid ?? '');
  const email = (authUser?.email ?? String(dbData?.email ?? '')).toLowerCase();
  const claims = authUser?.customClaims ?? {};
  const claimRole = typeof claims.role === 'string' ? normalizeRole(claims.role) : null;
  const dbRole = typeof dbData?.role === 'string' ? normalizeRole(dbData.role) : null;
  const role: PlatformRole = claimRole ?? dbRole ?? 'counselor';
  const permissions =
    role === 'super_admin'
      ? [...ALL_PERMISSIONS]
      : sanitizePermissions(dbData?.permissions, role);
  const institutionId =
    (typeof dbData?.institutionId === 'string' && dbData.institutionId.trim()) ||
    (typeof claims.institutionId === 'string' && claims.institutionId.trim()) ||
    null;
  const status: 'active' | 'disabled' | 'deleted' =
    dbData?.status === 'deleted'
      ? 'deleted'
      : authUser?.disabled || dbData?.status === 'disabled'
        ? 'disabled'
        : 'active';

  const isProtected =
    dbData?.isProtectedInitialSuperAdmin === true ||
    (email === INITIAL_SUPER_ADMIN_EMAIL && role === 'super_admin');

  return {
    uid,
    email,
    displayName:
      authUser?.displayName ||
      (typeof dbData?.displayName === 'string' && dbData.displayName) ||
      email.split('@')[0] ||
      'User',
    role,
    permissions,
    institutionId,
    institutionName: institutionId ? institutionNameMap.get(institutionId) ?? institutionId : null,
    status,
    emailVerified: authUser?.emailVerified ?? Boolean(dbData?.emailVerified),
    createdAt: isoOrNull(authUser?.metadata.creationTime) ?? isoOrNull(dbData?.createdAt),
    lastSignInAt:
      isoOrNull(authUser?.metadata.lastSignInTime) ?? isoOrNull(dbData?.lastLoginAt),
    isProtectedInitialSuperAdmin: isProtected,
  };
}

function ensureInstitutionScope(
  actor: AuthenticatedUser,
  targetInstitutionId: string | null | undefined,
  actionLabel: string
): void {
  if (actor.role === 'super_admin') return;
  if (!actor.institutionId) return;
  if (targetInstitutionId && targetInstitutionId !== actor.institutionId) {
    throw new AdminOperationError(
      403,
      'INSTITUTION_BOUNDARY',
      `Cross-institution access denied for ${actionLabel}.`
    );
  }
}

export async function listAllManagedUsers(actor: AuthenticatedUser): Promise<ManagedUserDto[]> {
  const { auth, db } = requireAdminServices();

  const [usersResult, usersSnap, instSnap] = await Promise.all([
    auth.listUsers(1000),
    db.collection('users').get(),
    db.collection('institutions').get(),
  ]);

  const instMap = new Map<string, string>();
  for (const doc of instSnap.docs) {
    const data = doc.data();
    instMap.set(doc.id, String(data.name ?? doc.id));
  }

  const dbMap = new Map<string, Record<string, unknown>>();
  for (const doc of usersSnap.docs) {
    dbMap.set(doc.id, doc.data());
  }

  const seenUids = new Set<string>();
  const merged: ManagedUserDto[] = [];

  for (const authUser of usersResult.users) {
    seenUids.add(authUser.uid);
    merged.push(mergeManagedUser(authUser, dbMap.get(authUser.uid) ?? null, instMap));
  }

  for (const [uid, dbData] of dbMap.entries()) {
    if (!seenUids.has(uid)) {
      merged.push(mergeManagedUser(null, { ...dbData, uid }, instMap));
    }
  }

  const visible =
    actor.role === 'super_admin' || !actor.institutionId
      ? merged
      : merged.filter((u) => u.institutionId === actor.institutionId);

  return visible.sort((a, b) => {
    const rank = { super_admin: 0, admin: 1, counselor: 2, viewer: 3 };
    if (rank[a.role] !== rank[b.role]) return rank[a.role] - rank[b.role];
    return a.email.localeCompare(b.email);
  });
}

export async function getManagedUserDetail(
  actor: AuthenticatedUser,
  uid: string
): Promise<ManagedUserDto> {
  const { auth, db } = requireAdminServices();
  const [authUser, userDoc, instSnap, studentsSnap] = await Promise.all([
    auth.getUser(uid).catch(() => null),
    db.doc(`users/${uid}`).get(),
    db.collection('institutions').get(),
    db.collection(`users/${uid}/students`).count().get().catch(() => null),
  ]);

  if (!authUser && !userDoc.exists) {
    throw new AdminOperationError(404, 'USER_NOT_FOUND', 'User record does not exist.');
  }

  const instMap = new Map<string, string>();
  for (const doc of instSnap.docs) {
    instMap.set(doc.id, String(doc.data().name ?? doc.id));
  }

  const dto = mergeManagedUser(
    authUser,
    userDoc.exists ? (userDoc.data() as Record<string, unknown>) : null,
    instMap
  );
  ensureInstitutionScope(actor, dto.institutionId, 'viewing user details');
  dto.studentCount = studentsSnap ? studentsSnap.data().count : 0;
  return dto;
}

export async function getAdminDashboardOverview(actor: AuthenticatedUser) {
  const { db } = requireAdminServices();
  const [users, institutions, invitations, logs] = await Promise.all([
    listAllManagedUsers(actor),
    listInstitutions(actor),
    listInvitations(actor),
    listAuditLogs(actor, 12),
  ]);

  const now = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  return {
    stats: {
      totalUsers: users.filter((u) => u.status !== 'deleted').length,
      activeUsers: users.filter((u) => u.status === 'active').length,
      disabledUsers: users.filter((u) => u.status === 'disabled').length,
      totalAdmins: users.filter((u) => (u.role === 'admin' || u.role === 'super_admin') && u.status !== 'deleted').length,
      totalSuperAdmins: users.filter((u) => u.role === 'super_admin' && u.status !== 'deleted').length,
      totalInstitutions: institutions.length,
      activeInstitutions: institutions.filter((i) => i.status === 'active').length,
      recentUsers7d: users.filter((u) => {
        if (!u.createdAt || u.status === 'deleted') return false;
        return now - new Date(u.createdAt).getTime() <= sevenDaysMs;
      }).length,
      pendingInvitations: invitations.filter((inv) => inv.status === 'pending').length,
    },
    recentActivity: logs,
    settingsDocExists: (await db.doc('platformConfig/security').get()).exists,
  };
}

export async function createInvitationOrUser(params: {
  actor: AuthenticatedUser;
  name: string;
  email: string;
  institutionId: string | null;
  role: PlatformRole;
  permissions?: AdminPermission[];
  provisionMethod: 'invite' | 'direct';
  expiresInDays?: number;
  req?: Request;
}) {
  const { auth, db } = requireAdminServices();
  const targetEmail = params.email.trim().toLowerCase();

  if (params.role === 'super_admin' && params.actor.role !== 'super_admin') {
    throw new AdminOperationError(
      403,
      'ESCALATION_DENIED',
      'Only a Super Admin can invite or create another Super Admin.'
    );
  }
  if (params.role === 'admin' && params.actor.role !== 'super_admin') {
    throw new AdminOperationError(
      403,
      'ESCALATION_DENIED',
      'Only a Super Admin can provision Administrator accounts.'
    );
  }

  const effectiveInstitutionId =
    params.actor.role !== 'super_admin' && params.actor.institutionId
      ? params.actor.institutionId
      : params.institutionId || null;

  ensureInstitutionScope(params.actor, effectiveInstitutionId, 'creating user');

  let institutionName: string | null = null;
  if (effectiveInstitutionId) {
    const instDoc = await db.doc(`institutions/${effectiveInstitutionId}`).get();
    if (!instDoc.exists) {
      throw new AdminOperationError(404, 'INSTITUTION_NOT_FOUND', 'Selected institution was not found.');
    }
    institutionName = String(instDoc.data()?.name ?? effectiveInstitutionId);
  }

  const resolvedPerms = sanitizePermissions(params.permissions, params.role);
  if (
    params.role === 'admin' &&
    !isSubsetOfPermissions(resolvedPerms, params.actor.role, params.actor.permissions)
  ) {
    throw new AdminOperationError(
      403,
      'ESCALATION_DENIED',
      'Cannot grant permissions exceeding your own authority.'
    );
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashInvitationToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (params.expiresInDays ?? 7) * 24 * 60 * 60 * 1000);

  // Revoke previous active pending invitations for the same email
  const existingInvites = await db
    .collection('invitations')
    .where('email', '==', targetEmail)
    .where('status', '==', 'pending')
    .get();
  for (const doc of existingInvites.docs) {
    await doc.ref.update({ status: 'revoked', revokedAt: now.toISOString() });
  }

  let provisionedUid: string | null = null;
  let passwordSetupLink: string | null = null;

  if (params.provisionMethod === 'direct') {
    const existingUser = await auth.getUserByEmail(targetEmail).catch(() => null);
    if (existingUser) {
      throw new AdminOperationError(
        409,
        'USER_EXISTS',
        'A Firebase user with this email already exists.'
      );
    }

    const createdUser = await auth.createUser({
      email: targetEmail,
      displayName: params.name.trim(),
      emailVerified: false,
      disabled: false,
    });
    provisionedUid = createdUser.uid;
    await auth.setCustomUserClaims(createdUser.uid, {
      role: params.role,
      institutionId: effectiveInstitutionId,
      disabled: false,
    });
    await db.doc(`users/${createdUser.uid}`).set(
      {
        uid: createdUser.uid,
        email: targetEmail,
        displayName: params.name.trim(),
        photoURL: '',
        role: params.role,
        permissions: resolvedPerms,
        institutionId: effectiveInstitutionId,
        status: 'active',
        emailVerified: false,
        invitedBy: params.actor.uid,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
      { merge: true }
    );
    passwordSetupLink = await auth.generatePasswordResetLink(targetEmail);
  }

  const inviteRef = await db.collection('invitations').add({
    email: targetEmail,
    name: params.name.trim(),
    institutionId: effectiveInstitutionId,
    institutionName,
    role: params.role,
    permissions: resolvedPerms,
    tokenHash,
    status: params.provisionMethod === 'direct' ? 'accepted' : 'pending',
    invitedByUid: params.actor.uid,
    invitedByEmail: params.actor.email,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    acceptedAt: params.provisionMethod === 'direct' ? now.toISOString() : null,
    revokedAt: null,
  });

  const baseUrl = buildPublicAppUrl(params.req);
  const inviteUrl = `${baseUrl}/?inviteToken=${rawToken}`;

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: params.provisionMethod === 'direct' ? 'USER_CREATED' : 'USER_INVITED',
    targetType: params.provisionMethod === 'direct' ? 'user' : 'invitation',
    targetId: provisionedUid ?? inviteRef.id,
    targetLabel: targetEmail,
    status: 'success',
    requestId: params.req?.requestId,
    after: {
      role: params.role,
      institutionId: effectiveInstitutionId,
      provisionMethod: params.provisionMethod,
    },
  });

  return {
    invitationId: inviteRef.id,
    uid: provisionedUid,
    inviteUrl: params.provisionMethod === 'invite' ? inviteUrl : passwordSetupLink,
    expiresAt: expiresAt.toISOString(),
    status: params.provisionMethod === 'direct' ? 'accepted' : 'pending',
  };
}

export async function updateManagedUser(params: {
  actor: AuthenticatedUser;
  uid: string;
  displayName?: string;
  institutionId?: string | null;
  role?: PlatformRole;
  status?: 'active' | 'disabled';
  req?: Request;
}) {
  const { auth, db } = requireAdminServices();
  const target = await getManagedUserDetail(params.actor, params.uid);

  if (
    target.isProtectedInitialSuperAdmin &&
    ((params.role && params.role !== 'super_admin') || params.status === 'disabled')
  ) {
    throw new AdminOperationError(
      403,
      'PROTECTED_SUPER_ADMIN',
      'The initial Super Admin account cannot be downgraded or disabled.'
    );
  }

  if (target.role === 'super_admin' && params.actor.role !== 'super_admin') {
    throw new AdminOperationError(
      403,
      'PROTECTED_SUPER_ADMIN',
      'Ordinary administrators cannot modify a Super Admin account.'
    );
  }

  if (
    params.role &&
    (params.role === 'super_admin' || params.role === 'admin' || target.role === 'admin') &&
    params.actor.role !== 'super_admin'
  ) {
    throw new AdminOperationError(
      403,
      'ESCALATION_DENIED',
      'Only a Super Admin can change administrator roles.'
    );
  }

  if (
    target.role === 'super_admin' &&
    ((params.role && params.role !== 'super_admin') || params.status === 'disabled')
  ) {
    await ensureAnotherSuperAdminRemains(params.uid);
  }

  const nextRole = params.role ?? target.role;
  const nextInstitutionId =
    params.actor.role === 'super_admin'
      ? params.institutionId !== undefined
        ? params.institutionId || null
        : target.institutionId
      : target.institutionId;

  const nextStatus = params.status ?? (target.status === 'deleted' ? 'active' : target.status);
  const nextPerms =
    nextRole === target.role
      ? target.permissions
      : [...ROLE_DEFAULT_PERMISSIONS[nextRole]];

  const authUser = await auth.getUser(params.uid).catch(() => null);
  if (authUser) {
    if (params.displayName !== undefined || params.status !== undefined) {
      await auth.updateUser(params.uid, {
        ...(params.displayName !== undefined ? { displayName: params.displayName.trim() } : {}),
        ...(params.status !== undefined ? { disabled: nextStatus === 'disabled' } : {}),
      });
    }
    const existingClaims = authUser.customClaims ?? {};
    await auth.setCustomUserClaims(params.uid, {
      ...existingClaims,
      role: nextRole,
      institutionId: nextInstitutionId,
      disabled: nextStatus === 'disabled',
    });
    if (nextStatus === 'disabled' || nextRole !== target.role) {
      await auth.revokeRefreshTokens(params.uid);
    }
  }

  await db.doc(`users/${params.uid}`).set(
    {
      uid: params.uid,
      email: target.email,
      displayName: params.displayName?.trim() || target.displayName,
      role: nextRole,
      permissions: nextPerms,
      institutionId: nextInstitutionId,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'USER_UPDATED',
    targetType: 'user',
    targetId: params.uid,
    targetLabel: target.email,
    status: 'success',
    requestId: params.req?.requestId,
    before: {
      displayName: target.displayName,
      institutionId: target.institutionId,
      role: target.role,
      status: target.status,
    },
    after: {
      displayName: params.displayName?.trim() || target.displayName,
      institutionId: nextInstitutionId,
      role: nextRole,
      status: nextStatus,
    },
  });

  return getManagedUserDetail(params.actor, params.uid);
}

async function ensureAnotherSuperAdminRemains(excludingUid: string): Promise<void> {
  const { auth, db } = requireAdminServices();
  const [usersResult, usersSnap] = await Promise.all([
    auth.listUsers(1000),
    db.collection('users').where('role', '==', 'super_admin').get(),
  ]);

  const activeSuperAdminUids = new Set<string>();
  const disabledSet = new Set<string>();
  for (const u of usersResult.users) {
    if (u.disabled) disabledSet.add(u.uid);
    if (u.customClaims?.role === 'super_admin' && !u.disabled) {
      activeSuperAdminUids.add(u.uid);
    }
  }
  for (const doc of usersSnap.docs) {
    const data = doc.data();
    if (data.status !== 'disabled' && data.status !== 'deleted' && !disabledSet.has(doc.id)) {
      activeSuperAdminUids.add(doc.id);
    }
  }

  activeSuperAdminUids.delete(excludingUid);
  if (activeSuperAdminUids.size === 0) {
    throw new AdminOperationError(
      409,
      'LAST_SUPER_ADMIN_PROTECTED',
      'Cannot disable, demote, or remove the last remaining active Super Admin account.'
    );
  }
}

export async function setUserDisabledState(params: {
  actor: AuthenticatedUser;
  uid: string;
  disabled: boolean;
  req?: Request;
}) {
  const { auth, db } = requireAdminServices();
  const target = await getManagedUserDetail(params.actor, params.uid);

  if (target.uid === params.actor.uid && params.disabled) {
    throw new AdminOperationError(400, 'SELF_DISABLE_DENIED', 'You cannot disable your own active account.');
  }
  if (target.isProtectedInitialSuperAdmin && params.disabled) {
    throw new AdminOperationError(
      403,
      'PROTECTED_SUPER_ADMIN',
      'The initial Super Admin account cannot be disabled.'
    );
  }
  if ((target.role === 'super_admin' || target.role === 'admin') && params.actor.role !== 'super_admin') {
    throw new AdminOperationError(
      403,
      'ADMIN_PROTECTION',
      'Only a Super Admin can disable or re-enable administrator accounts.'
    );
  }
  if (target.role === 'super_admin' && params.disabled) {
    await ensureAnotherSuperAdminRemains(params.uid);
  }

  const authUser = await auth.getUser(params.uid);
  await auth.updateUser(params.uid, { disabled: params.disabled });
  await auth.setCustomUserClaims(params.uid, {
    ...(authUser.customClaims ?? {}),
    role: target.role,
    institutionId: target.institutionId,
    disabled: params.disabled,
  });
  if (params.disabled) {
    await auth.revokeRefreshTokens(params.uid);
  }

  const nextStatus = params.disabled ? 'disabled' : 'active';
  await db.doc(`users/${params.uid}`).set(
    {
      uid: params.uid,
      email: target.email,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: params.disabled ? 'USER_DISABLED' : 'USER_ENABLED',
    targetType: 'user',
    targetId: params.uid,
    targetLabel: target.email,
    status: 'success',
    requestId: params.req?.requestId,
    before: { status: target.status },
    after: { status: nextStatus, tokensRevoked: params.disabled },
  });

  return getManagedUserDetail(params.actor, params.uid);
}

export async function deleteUserPreservingRecords(params: {
  actor: AuthenticatedUser;
  uid: string;
  confirmEmail: string;
  reassignToUid?: string | null;
  req?: Request;
}) {
  const { auth, db } = requireAdminServices();
  const target = await getManagedUserDetail(params.actor, params.uid);

  if (target.uid === params.actor.uid) {
    throw new AdminOperationError(400, 'SELF_DELETE_DENIED', 'You cannot delete your own account.');
  }
  if (target.isProtectedInitialSuperAdmin || target.email === INITIAL_SUPER_ADMIN_EMAIL) {
    throw new AdminOperationError(
      403,
      'PROTECTED_SUPER_ADMIN',
      'The initial Super Admin account cannot be deleted.'
    );
  }
  if ((target.role === 'super_admin' || target.role === 'admin') && params.actor.role !== 'super_admin') {
    throw new AdminOperationError(
      403,
      'ADMIN_PROTECTION',
      'Only a Super Admin can delete administrator accounts.'
    );
  }
  if (target.role === 'super_admin') {
    await ensureAnotherSuperAdminRemains(params.uid);
  }

  if (params.confirmEmail.trim().toLowerCase() !== target.email.toLowerCase()) {
    throw new AdminOperationError(
      400,
      'CONFIRM_EMAIL_MISMATCH',
      'Confirmation email did not match the target user email.'
    );
  }

  let reassignedCount = 0;
  if (params.reassignToUid && params.reassignToUid !== params.uid) {
    const destUser = await getManagedUserDetail(params.actor, params.reassignToUid);
    if (destUser.status !== 'active') {
      throw new AdminOperationError(
        400,
        'INVALID_REASSIGN_TARGET',
        'Destination counselor account must be active.'
      );
    }

    for (const subcol of ['students', 'calls', 'knowledgeBase'] as const) {
      const snap = await db.collection(`users/${params.uid}/${subcol}`).get();
      if (!snap.empty) {
        const batch = db.batch();
        for (const docSnap of snap.docs) {
          batch.set(db.doc(`users/${params.reassignToUid}/${subcol}/${docSnap.id}`), docSnap.data(), {
            merge: true,
          });
          reassignedCount += 1;
        }
        await batch.commit();
      }
    }
  }

  // Delete Firebase Authentication login only; retain student/call/note archive under users/{uid}
  const authUser = await auth.getUser(params.uid).catch(() => null);
  if (authUser) {
    await auth.revokeRefreshTokens(params.uid).catch(() => {});
    await auth.deleteUser(params.uid);
  }

  await db.doc(`users/${params.uid}`).set(
    {
      status: 'deleted',
      role: 'viewer',
      permissions: [],
      deletedAt: new Date().toISOString(),
      deletedBy: params.actor.uid,
      reassignedToUid: params.reassignToUid ?? null,
    },
    { merge: true }
  );

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'USER_DELETED',
    targetType: 'user',
    targetId: params.uid,
    targetLabel: target.email,
    status: 'success',
    requestId: params.req?.requestId,
    before: { role: target.role, status: target.status },
    after: {
      status: 'deleted',
      studentDataRetained: true,
      reassignedToUid: params.reassignToUid ?? null,
      reassignedDocuments: reassignedCount,
    },
  });

  return {
    uid: params.uid,
    deleted: true,
    studentDataRetained: true,
    reassignedDocuments: reassignedCount,
  };
}

export async function promoteUserToAdmin(params: {
  actor: AuthenticatedUser;
  uid: string;
  role: 'admin' | 'super_admin';
  permissions?: AdminPermission[];
  institutionId?: string | null;
  reason?: string;
  req?: Request;
}) {
  const { auth, db } = requireAdminServices();
  if (params.actor.role !== 'super_admin') {
    throw new AdminOperationError(
      403,
      'SUPER_ADMIN_REQUIRED',
      'Only a Super Admin can promote users to administrator roles.'
    );
  }

  const target = await getManagedUserDetail(params.actor, params.uid);
  if (target.status !== 'active') {
    throw new AdminOperationError(400, 'USER_INACTIVE', 'Cannot promote a disabled or deleted user.');
  }
  if (!target.emailVerified) {
    throw new AdminOperationError(
      400,
      'EMAIL_UNVERIFIED',
      'Target user must have a verified email address before receiving administrative privileges.'
    );
  }

  const nextPerms =
    params.role === 'super_admin'
      ? [...ALL_PERMISSIONS]
      : sanitizePermissions(params.permissions, 'admin');

  const nextInstitutionId =
    params.institutionId !== undefined ? params.institutionId : target.institutionId;

  const authUser = await auth.getUser(params.uid);
  await auth.setCustomUserClaims(params.uid, {
    ...(authUser.customClaims ?? {}),
    role: params.role,
    institutionId: nextInstitutionId,
    disabled: false,
  });
  await auth.revokeRefreshTokens(params.uid);

  await db.doc(`users/${params.uid}`).set(
    {
      uid: params.uid,
      email: target.email,
      displayName: target.displayName,
      role: params.role,
      permissions: nextPerms,
      institutionId: nextInstitutionId,
      status: 'active',
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'ADMIN_PROMOTED',
    targetType: 'user',
    targetId: params.uid,
    targetLabel: target.email,
    status: 'success',
    requestId: params.req?.requestId,
    before: { role: target.role, permissions: target.permissions },
    after: {
      role: params.role,
      permissions: nextPerms,
      institutionId: nextInstitutionId,
      reason: params.reason ?? null,
    },
  });

  return getManagedUserDetail(params.actor, params.uid);
}

export async function demoteAdminUser(params: {
  actor: AuthenticatedUser;
  uid: string;
  nextRole: 'counselor' | 'viewer';
  revokeTokens: boolean;
  reason?: string;
  req?: Request;
}) {
  const { auth, db } = requireAdminServices();
  if (params.actor.role !== 'super_admin') {
    throw new AdminOperationError(
      403,
      'SUPER_ADMIN_REQUIRED',
      'Only a Super Admin can remove administrator privileges.'
    );
  }

  const target = await getManagedUserDetail(params.actor, params.uid);
  if (target.isProtectedInitialSuperAdmin || target.email === INITIAL_SUPER_ADMIN_EMAIL) {
    throw new AdminOperationError(
      403,
      'PROTECTED_SUPER_ADMIN',
      'The initial Super Admin account cannot be demoted.'
    );
  }
  if (target.role === 'super_admin') {
    await ensureAnotherSuperAdminRemains(params.uid);
  }

  const authUser = await auth.getUser(params.uid);
  await auth.setCustomUserClaims(params.uid, {
    ...(authUser.customClaims ?? {}),
    role: params.nextRole,
    institutionId: target.institutionId,
    disabled: target.status === 'disabled',
  });

  if (params.revokeTokens) {
    await auth.revokeRefreshTokens(params.uid);
  }

  await db.doc(`users/${params.uid}`).set(
    {
      role: params.nextRole,
      permissions: [],
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'ADMIN_DEMOTED',
    targetType: 'user',
    targetId: params.uid,
    targetLabel: target.email,
    status: 'success',
    requestId: params.req?.requestId,
    before: { role: target.role, permissions: target.permissions },
    after: {
      role: params.nextRole,
      permissions: [],
      tokensRevoked: params.revokeTokens,
      reason: params.reason ?? null,
    },
  });

  return getManagedUserDetail(params.actor, params.uid);
}

export async function updateAdminPermissions(params: {
  actor: AuthenticatedUser;
  uid: string;
  permissions: AdminPermission[];
  req?: Request;
}) {
  const { auth, db } = requireAdminServices();
  if (params.actor.role !== 'super_admin') {
    throw new AdminOperationError(
      403,
      'SUPER_ADMIN_REQUIRED',
      'Only a Super Admin can modify administrator permissions.'
    );
  }

  const target = await getManagedUserDetail(params.actor, params.uid);
  if (target.isProtectedInitialSuperAdmin || target.role === 'super_admin') {
    throw new AdminOperationError(
      400,
      'SUPER_ADMIN_IMMUTABLE',
      'Super Admin permissions encompass all platform capabilities and cannot be stripped.'
    );
  }
  if (target.role !== 'admin') {
    throw new AdminOperationError(
      400,
      'NOT_AN_ADMIN',
      'Granular permissions apply only to Administrator accounts. Promote the user first.'
    );
  }

  const nextPerms = sanitizePermissions(params.permissions, 'admin');
  await db.doc(`users/${params.uid}`).set(
    {
      permissions: nextPerms,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
  await auth.revokeRefreshTokens(params.uid);

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'PERMISSIONS_UPDATED',
    targetType: 'user',
    targetId: params.uid,
    targetLabel: target.email,
    status: 'success',
    requestId: params.req?.requestId,
    before: { permissions: target.permissions },
    after: { permissions: nextPerms },
  });

  return getManagedUserDetail(params.actor, params.uid);
}

export async function listInstitutions(actor: AuthenticatedUser): Promise<InstitutionDto[]> {
  const { db } = requireAdminServices();
  const [instSnap, usersSnap] = await Promise.all([
    db.collection('institutions').get(),
    db.collection('users').get(),
  ]);

  const userCountByInst = new Map<string, number>();
  for (const u of usersSnap.docs) {
    const data = u.data();
    const instId = typeof data.institutionId === 'string' ? data.institutionId : '';
    if (instId && data.status !== 'deleted') {
      userCountByInst.set(instId, (userCountByInst.get(instId) ?? 0) + 1);
    }
  }

  const items: InstitutionDto[] = instSnap.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      name: String(d.name ?? doc.id),
      code: String(d.code ?? doc.id),
      campuses: Array.isArray(d.campuses) ? d.campuses.map(String) : ['Pune'],
      contactEmail: String(d.contactEmail ?? ''),
      status: d.status === 'inactive' ? 'inactive' : 'active',
      adminUids: Array.isArray(d.adminUids) ? d.adminUids.map(String) : [],
      userCount: userCountByInst.get(doc.id) ?? 0,
      createdAt: isoOrNull(d.createdAt) ?? new Date().toISOString(),
      updatedAt: isoOrNull(d.updatedAt) ?? new Date().toISOString(),
      createdBy: String(d.createdBy ?? ''),
    };
  });

  const filtered =
    actor.role === 'super_admin' || !actor.institutionId
      ? items
      : items.filter((i) => i.id === actor.institutionId);

  return filtered.sort((a, b) => a.name.localeCompare(b.name));
}

export async function createInstitution(params: {
  actor: AuthenticatedUser;
  name: string;
  code: string;
  campuses: string[];
  contactEmail?: string;
  adminUids?: string[];
  req?: Request;
}): Promise<InstitutionDto> {
  const { db } = requireAdminServices();
  const codeUpper = params.code.trim().toUpperCase();
  const existing = await db.collection('institutions').where('code', '==', codeUpper).limit(1).get();
  if (!existing.empty) {
    throw new AdminOperationError(409, 'INSTITUTION_EXISTS', `Institution code ${codeUpper} already exists.`);
  }

  const now = new Date().toISOString();
  const docId = codeUpper.toLowerCase();
  const payload = {
    name: params.name.trim(),
    code: codeUpper,
    campuses: params.campuses,
    contactEmail: params.contactEmail?.trim() ?? '',
    status: 'active',
    adminUids: params.adminUids ?? [],
    createdAt: now,
    updatedAt: now,
    createdBy: params.actor.uid,
  };

  await db.doc(`institutions/${docId}`).set(payload);

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'INSTITUTION_CREATED',
    targetType: 'institution',
    targetId: docId,
    targetLabel: payload.name,
    status: 'success',
    requestId: params.req?.requestId,
    after: { code: codeUpper, campuses: params.campuses },
  });

  return {
    id: docId,
    ...payload,
    status: 'active',
    userCount: 0,
  };
}

export async function updateInstitution(params: {
  actor: AuthenticatedUser;
  id: string;
  patch: {
    name?: string;
    code?: string;
    campuses?: string[];
    contactEmail?: string;
    status?: 'active' | 'inactive';
    adminUids?: string[];
  };
  req?: Request;
}): Promise<InstitutionDto> {
  const { db } = requireAdminServices();
  ensureInstitutionScope(params.actor, params.id, 'updating institution');

  const ref = db.doc(`institutions/${params.id}`);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AdminOperationError(404, 'INSTITUTION_NOT_FOUND', 'Institution not found.');
  }
  const prev = snap.data() as Record<string, unknown>;
  const now = new Date().toISOString();

  const updateFields: Record<string, unknown> = { updatedAt: now };
  if (params.patch.name !== undefined) updateFields.name = params.patch.name.trim();
  if (params.patch.code !== undefined) updateFields.code = params.patch.code.trim().toUpperCase();
  if (params.patch.campuses !== undefined) updateFields.campuses = params.patch.campuses;
  if (params.patch.contactEmail !== undefined) updateFields.contactEmail = params.patch.contactEmail.trim();
  if (params.patch.status !== undefined) updateFields.status = params.patch.status;
  if (params.patch.adminUids !== undefined) updateFields.adminUids = params.patch.adminUids;

  await ref.set(updateFields, { merge: true });

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: params.patch.status === 'inactive' ? 'INSTITUTION_DEACTIVATED' : 'INSTITUTION_MODIFIED',
    targetType: 'institution',
    targetId: params.id,
    targetLabel: String(updateFields.name ?? prev.name ?? params.id),
    status: 'success',
    requestId: params.req?.requestId,
    before: { name: prev.name, status: prev.status, code: prev.code },
    after: updateFields,
  });

  const all = await listInstitutions(params.actor);
  const updated = all.find((i) => i.id === params.id);
  if (!updated) {
    throw new AdminOperationError(404, 'INSTITUTION_NOT_FOUND', 'Institution not found after update.');
  }
  return updated;
}

export async function listInvitations(actor: AuthenticatedUser): Promise<InvitationDto[]> {
  const { db } = requireAdminServices();
  const snap = await db.collection('invitations').get();
  const nowMs = Date.now();

  const list: InvitationDto[] = snap.docs.map((doc) => {
    const d = doc.data();
    const expiresAt = isoOrNull(d.expiresAt) ?? new Date().toISOString();
    let status = (d.status as InvitationDto['status']) || 'pending';
    if (status === 'pending' && new Date(expiresAt).getTime() < nowMs) {
      status = 'expired';
    }
    return {
      id: doc.id,
      email: String(d.email ?? ''),
      name: String(d.name ?? ''),
      institutionId: typeof d.institutionId === 'string' ? d.institutionId : null,
      institutionName: typeof d.institutionName === 'string' ? d.institutionName : null,
      role: normalizeRole(d.role),
      permissions: sanitizePermissions(d.permissions, normalizeRole(d.role)),
      status,
      invitedByUid: String(d.invitedByUid ?? ''),
      invitedByEmail: String(d.invitedByEmail ?? ''),
      createdAt: isoOrNull(d.createdAt) ?? new Date().toISOString(),
      expiresAt,
      acceptedAt: isoOrNull(d.acceptedAt),
      revokedAt: isoOrNull(d.revokedAt),
    };
  });

  const filtered =
    actor.role === 'super_admin' || !actor.institutionId
      ? list
      : list.filter((i) => i.institutionId === actor.institutionId);

  return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function resendInvitation(params: {
  actor: AuthenticatedUser;
  id: string;
  req?: Request;
}) {
  const { db } = requireAdminServices();
  const ref = db.doc(`invitations/${params.id}`);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AdminOperationError(404, 'INVITE_NOT_FOUND', 'Invitation not found.');
  }
  const d = snap.data() as Record<string, unknown>;
  ensureInstitutionScope(
    params.actor,
    typeof d.institutionId === 'string' ? d.institutionId : null,
    'resending invitation'
  );
  if (d.status === 'accepted') {
    throw new AdminOperationError(400, 'ALREADY_ACCEPTED', 'Invitation has already been accepted.');
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const nextExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await ref.update({
    tokenHash: hashInvitationToken(rawToken),
    status: 'pending',
    expiresAt: nextExpiry,
    revokedAt: null,
  });

  const inviteUrl = `${buildPublicAppUrl(params.req)}/?inviteToken=${rawToken}`;
  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'INVITATION_RESENT',
    targetType: 'invitation',
    targetId: params.id,
    targetLabel: String(d.email ?? params.id),
    status: 'success',
    requestId: params.req?.requestId,
    after: { expiresAt: nextExpiry },
  });

  return { id: params.id, inviteUrl, expiresAt: nextExpiry };
}

export async function revokeInvitation(params: {
  actor: AuthenticatedUser;
  id: string;
  req?: Request;
}) {
  const { db } = requireAdminServices();
  const ref = db.doc(`invitations/${params.id}`);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AdminOperationError(404, 'INVITE_NOT_FOUND', 'Invitation not found.');
  }
  const d = snap.data() as Record<string, unknown>;
  ensureInstitutionScope(
    params.actor,
    typeof d.institutionId === 'string' ? d.institutionId : null,
    'revoking invitation'
  );

  if (d.status === 'accepted') {
    throw new AdminOperationError(400, 'ALREADY_ACCEPTED', 'Cannot revoke an already-accepted invitation.');
  }

  const revokedAt = new Date().toISOString();
  await ref.update({ status: 'revoked', revokedAt });

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'INVITATION_REVOKED',
    targetType: 'invitation',
    targetId: params.id,
    targetLabel: String(d.email ?? params.id),
    status: 'success',
    requestId: params.req?.requestId,
    before: { status: d.status },
    after: { status: 'revoked', revokedAt },
  });

  return { id: params.id, status: 'revoked' as const };
}

/**
 * Accepts a single-use cryptographic invitation token strictly for the
 * authenticated user whose email matches the invited address.
 */
export async function acceptInvitationToken(params: {
  actor: AuthenticatedUser;
  rawToken: string;
  req?: Request;
}) {
  const { auth, db } = requireAdminServices();
  const tokenHash = hashInvitationToken(params.rawToken);

  const matchSnap = await db
    .collection('invitations')
    .where('tokenHash', '==', tokenHash)
    .limit(1)
    .get();

  if (matchSnap.empty) {
    throw new AdminOperationError(404, 'INVITE_INVALID', 'Invitation link is invalid or does not exist.');
  }

  const inviteDoc = matchSnap.docs[0];
  const result = await db.runTransaction(async (tx) => {
    const freshSnap = await tx.get(inviteDoc.ref);
    if (!freshSnap.exists) {
      throw new AdminOperationError(404, 'INVITE_INVALID', 'Invitation not found.');
    }
    const inv = freshSnap.data() as Record<string, unknown>;
    if (inv.status !== 'pending') {
      throw new AdminOperationError(
        409,
        'INVITE_UNAVAILABLE',
        `Invitation is no longer active (status: ${String(inv.status)}).`
      );
    }

    const expiresAt = isoOrNull(inv.expiresAt);
    if (expiresAt && new Date(expiresAt).getTime() < Date.now()) {
      tx.update(inviteDoc.ref, { status: 'expired' });
      throw new AdminOperationError(410, 'INVITE_EXPIRED', 'Invitation link has expired.');
    }

    const invitedEmail = String(inv.email ?? '').trim().toLowerCase();
    if (!params.actor.email || params.actor.email.toLowerCase() !== invitedEmail) {
      throw new AdminOperationError(
        403,
        'INVITE_EMAIL_MISMATCH',
        `This invitation was issued to ${invitedEmail}. Sign in with that account to accept it.`
      );
    }

    if (!params.actor.emailVerified) {
      throw new AdminOperationError(
        403,
        'EMAIL_VERIFICATION_REQUIRED',
        'Verify your email address before accepting this workspace invitation.'
      );
    }

    const assignedRole = normalizeRole(inv.role);
    const assignedPerms = sanitizePermissions(inv.permissions, assignedRole);
    const assignedInstId = typeof inv.institutionId === 'string' ? inv.institutionId : null;
    const acceptedAt = new Date().toISOString();

    tx.update(inviteDoc.ref, {
      status: 'accepted',
      acceptedAt,
      acceptedByUid: params.actor.uid,
    });

    tx.set(
      db.doc(`users/${params.actor.uid}`),
      {
        uid: params.actor.uid,
        email: invitedEmail,
        role: assignedRole,
        permissions: assignedPerms,
        institutionId: assignedInstId,
        status: 'active',
        emailVerified: true,
        updatedAt: acceptedAt,
      },
      { merge: true }
    );

    return {
      role: assignedRole,
      permissions: assignedPerms,
      institutionId: assignedInstId,
      acceptedAt,
    };
  });

  const authUser = await auth.getUser(params.actor.uid);
  await auth.setCustomUserClaims(params.actor.uid, {
    ...(authUser.customClaims ?? {}),
    role: result.role,
    institutionId: result.institutionId,
    disabled: false,
  });

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: result.role,
    action: 'INVITATION_ACCEPTED',
    targetType: 'invitation',
    targetId: inviteDoc.id,
    targetLabel: params.actor.email,
    status: 'success',
    requestId: params.req?.requestId,
    after: {
      role: result.role,
      institutionId: result.institutionId,
    },
  });

  return result;
}

export async function listAuditLogs(
  actor: AuthenticatedUser,
  limitCount = 100
): Promise<AuditLogDto[]> {
  const { db } = requireAdminServices();
  const snap = await db
    .collection('auditLogs')
    .orderBy('timestamp', 'desc')
    .limit(Math.min(limitCount, 250))
    .get();

  const items: AuditLogDto[] = snap.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      actorUid: String(d.actorUid ?? ''),
      actorEmail: String(d.actorEmail ?? ''),
      actorRole: String(d.actorRole ?? ''),
      action: String(d.action ?? ''),
      targetType: String(d.targetType ?? ''),
      targetId: String(d.targetId ?? ''),
      targetLabel: String(d.targetLabel ?? d.targetId ?? ''),
      status: d.status === 'failure' ? 'failure' : 'success',
      requestId: String(d.requestId ?? ''),
      before: (d.before as Record<string, unknown> | null) ?? null,
      after: (d.after as Record<string, unknown> | null) ?? null,
      timestamp: isoOrNull(d.timestamp) ?? new Date().toISOString(),
    };
  });

  if (actor.role === 'super_admin' || !actor.institutionId) {
    return items;
  }
  return items.filter(
    (entry) =>
      entry.actorUid === actor.uid ||
      entry.after?.institutionId === actor.institutionId ||
      entry.before?.institutionId === actor.institutionId
  );
}

export async function getPlatformSecuritySettings(): Promise<PlatformSecuritySettingsDto> {
  if (!hasAdminServiceAccountCredentials()) {
    return {
      requireEmailVerifiedForPrivilege: true,
      allowPublicSignup: process.env.VITE_PUBLIC_SIGNUP_ENABLED !== 'false',
      reauthWindowMinutes: 30,
      allowedDomains: (process.env.ALLOWED_EMAIL_DOMAINS ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      updatedAt: null,
      updatedBy: null,
    };
  }
  const { db } = requireAdminServices();
  const snap = await db.doc('platformConfig/security').get();
  if (!snap.exists) {
    return {
      requireEmailVerifiedForPrivilege: true,
      allowPublicSignup: process.env.VITE_PUBLIC_SIGNUP_ENABLED !== 'false',
      reauthWindowMinutes: 30,
      allowedDomains: (process.env.ALLOWED_EMAIL_DOMAINS ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      updatedAt: null,
      updatedBy: null,
    };
  }
  const d = snap.data() as Record<string, unknown>;
  return {
    requireEmailVerifiedForPrivilege: d.requireEmailVerifiedForPrivilege !== false,
    allowPublicSignup: d.allowPublicSignup !== false,
    reauthWindowMinutes:
      typeof d.reauthWindowMinutes === 'number' ? d.reauthWindowMinutes : 30,
    allowedDomains: Array.isArray(d.allowedDomains) ? d.allowedDomains.map(String) : [],
    updatedAt: isoOrNull(d.updatedAt),
    updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : null,
  };
}

export async function updatePlatformSecuritySettings(params: {
  actor: AuthenticatedUser;
  patch: Partial<PlatformSecuritySettingsDto>;
  req?: Request;
}): Promise<PlatformSecuritySettingsDto> {
  const { db } = requireAdminServices();
  if (params.actor.role !== 'super_admin') {
    throw new AdminOperationError(
      403,
      'SUPER_ADMIN_REQUIRED',
      'Only a Super Admin can modify platform security settings.'
    );
  }

  const prev = await getPlatformSecuritySettings();
  const next: PlatformSecuritySettingsDto = {
    requireEmailVerifiedForPrivilege:
      params.patch.requireEmailVerifiedForPrivilege ?? prev.requireEmailVerifiedForPrivilege,
    allowPublicSignup: params.patch.allowPublicSignup ?? prev.allowPublicSignup,
    reauthWindowMinutes: params.patch.reauthWindowMinutes ?? prev.reauthWindowMinutes,
    allowedDomains: params.patch.allowedDomains ?? prev.allowedDomains,
    updatedAt: new Date().toISOString(),
    updatedBy: params.actor.email || params.actor.uid,
  };

  await db.doc('platformConfig/security').set(next, { merge: true });

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'SECURITY_SETTINGS_MODIFIED',
    targetType: 'platformConfig',
    targetId: 'security',
    targetLabel: 'Platform Security Policy',
    status: 'success',
    requestId: params.req?.requestId,
    before: {
      requireEmailVerifiedForPrivilege: prev.requireEmailVerifiedForPrivilege,
      allowPublicSignup: prev.allowPublicSignup,
      reauthWindowMinutes: prev.reauthWindowMinutes,
      allowedDomains: prev.allowedDomains,
    },
    after: {
      requireEmailVerifiedForPrivilege: next.requireEmailVerifiedForPrivilege,
      allowPublicSignup: next.allowPublicSignup,
      reauthWindowMinutes: next.reauthWindowMinutes,
      allowedDomains: next.allowedDomains,
    },
  });

  return next;
}

export interface SessionBootstrapResult {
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
  authState: 'authorized' | 'pending_approval' | 'onboarding_required' | 'access_denied';
  profileExisted: boolean;
  statusMessage?: string;
}

/**
 * Idempotently verifies and initializes an authenticated user's server-side profile
 * on first login while enforcing platform onboarding, approval, and domain policies.
 */
export async function bootstrapUserSessionOnLogin(
  actor: AuthenticatedUser,
  req?: Request
): Promise<SessionBootstrapResult> {
  if (!hasAdminServiceAccountCredentials()) {
    return {
      ...actor,
      adminCredentialsConfigured: false,
      authState: 'authorized',
      profileExisted: false,
    };
  }

  const { db } = requireAdminServices();
  const settings = await getPlatformSecuritySettings();
  const emailLower = actor.email.trim().toLowerCase();
  const emailDomain = emailLower.includes('@') ? emailLower.split('@')[1] : '';

  const pendingInvSnap = emailLower
    ? await db
        .collection('invitations')
        .where('email', '==', emailLower)
        .where('status', '==', 'pending')
        .limit(1)
        .get()
    : null;
  const hasPendingInvite = Boolean(pendingInvSnap && !pendingInvSnap.empty);

  const userRef = db.doc(`users/${actor.uid}`);
  const outcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    const nowIso = new Date().toISOString();

    if (snap.exists) {
      const data = snap.data() as Record<string, unknown>;
      const status = String(data.status ?? 'active');
      if (status === 'disabled' || status === 'deleted') {
        return {
          authState: 'access_denied' as const,
          profileExisted: true,
          role: 'viewer' as PlatformRole,
          permissions: [] as AdminPermission[],
          institutionId: null as string | null,
          isProtected: false,
          statusMessage: 'Your account is currently disabled or archived.',
        };
      }
      if (status === 'pending_approval') {
        return {
          authState: 'pending_approval' as const,
          profileExisted: true,
          role: 'viewer' as PlatformRole,
          permissions: [] as AdminPermission[],
          institutionId: null as string | null,
          isProtected: false,
          statusMessage:
            'Your account has been created and is awaiting administrator approval before accessing CounselIQ.',
        };
      }

      const resolvedRole = data.role ? normalizeRole(data.role) : actor.role;
      const resolvedPerms =
        resolvedRole === 'super_admin'
          ? [...ALL_PERMISSIONS]
          : sanitizePermissions(data.permissions, resolvedRole);
      const resolvedInst =
        typeof data.institutionId === 'string' && data.institutionId.trim()
          ? data.institutionId.trim()
          : actor.institutionId;

      tx.set(
        userRef,
        {
          emailVerified: actor.emailVerified,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      return {
        authState: 'authorized' as const,
        profileExisted: true,
        role: resolvedRole,
        permissions: resolvedPerms,
        institutionId: resolvedInst,
        isProtected: data.isProtectedInitialSuperAdmin === true,
      };
    }

    // First-time user profile initialization (never auto-promotes privileges)
    const allowedDomains = settings.allowedDomains.map((d) => d.trim().toLowerCase()).filter(Boolean);
    const domainAllowed =
      allowedDomains.length === 0 || (Boolean(emailDomain) && allowedDomains.includes(emailDomain));

    const isExistingPrivileged = actor.role === 'super_admin' || actor.role === 'admin';
    if (!domainAllowed && !hasPendingInvite && !isExistingPrivileged) {
      return {
        authState: 'access_denied' as const,
        profileExisted: false,
        role: 'viewer' as PlatformRole,
        permissions: [] as AdminPermission[],
        institutionId: null as string | null,
        isProtected: false,
        statusMessage: 'Your email domain is not authorized for this CounselIQ institution workspace.',
      };
    }

    if (!settings.allowPublicSignup && !hasPendingInvite && !isExistingPrivileged) {
      tx.set(userRef, {
        uid: actor.uid,
        email: emailLower,
        displayName: actor.displayName || emailLower.split('@')[0] || 'Counselor',
        photoURL: '',
        role: 'viewer',
        permissions: [],
        institutionId: null,
        status: 'pending_approval',
        emailVerified: actor.emailVerified,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastLoginAt: FieldValue.serverTimestamp(),
      });

      return {
        authState: 'pending_approval' as const,
        profileExisted: false,
        role: 'viewer' as PlatformRole,
        permissions: [] as AdminPermission[],
        institutionId: null as string | null,
        isProtected: false,
        statusMessage:
          'Public self-registration is restricted. Your account is pending administrator approval.',
      };
    }

    const initialRole: PlatformRole = isExistingPrivileged ? actor.role : 'counselor';
    const initialPerms = sanitizePermissions(actor.permissions, initialRole);

    tx.set(userRef, {
      uid: actor.uid,
      email: emailLower,
      displayName: actor.displayName || emailLower.split('@')[0] || 'Counselor',
      photoURL: '',
      role: initialRole,
      permissions: initialPerms,
      institutionId: actor.institutionId ?? null,
      status: 'active',
      emailVerified: actor.emailVerified,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: FieldValue.serverTimestamp(),
    });

    return {
      authState: hasPendingInvite && initialRole === 'counselor' ? ('authorized' as const) : ('authorized' as const),
      profileExisted: false,
      role: initialRole,
      permissions: initialPerms,
      institutionId: actor.institutionId ?? null,
      isProtected: false,
    };
  });

  if (!outcome.profileExisted && outcome.authState === 'authorized') {
    void writeAuditLog({
      actorUid: actor.uid,
      actorEmail: emailLower,
      actorRole: outcome.role,
      action: 'USER_FIRST_LOGIN_INITIALIZED',
      targetType: 'user',
      targetId: actor.uid,
      targetLabel: emailLower,
      status: 'success',
      requestId: req?.requestId,
      after: {
        role: outcome.role,
        institutionId: outcome.institutionId,
      },
    });
  }

  return {
    uid: actor.uid,
    email: actor.email,
    displayName: actor.displayName,
    emailVerified: actor.emailVerified,
    role: outcome.role,
    permissions: outcome.permissions,
    institutionId: outcome.institutionId,
    authTime: actor.authTime,
    isProtectedInitialSuperAdmin: outcome.isProtected,
    adminCredentialsConfigured: true,
    authState: outcome.authState,
    profileExisted: outcome.profileExisted,
    statusMessage: outcome.statusMessage,
  };
}
