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
  DEFAULT_CENTER_IDS,
  INITIAL_SUPER_ADMIN_EMAIL,
  ROLE_DEFAULT_PERMISSIONS,
  centerIdToDisplayName,
  isSubsetOfPermissions,
  normalizeRole,
  sanitizePermissions,
  type AdminPermission,
  type PlatformRole,
} from './permissions.js';
import { sendInvitationEmail } from './mailer.js';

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
  centerIds: string[];
  centerNames: string[];
  primaryCenterId: string | null;
  designation?: string;
  phone?: string;
  mustChangePassword?: boolean;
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
  centerIds: string[];
  centerNames: string[];
  designation?: string;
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
  institutionNameMap: Map<string, string>,
  centerNameMap: Map<string, string> = new Map()
): ManagedUserDto {
  const uid = authUser?.uid ?? String(dbData?.uid ?? '');
  const email = (authUser?.email ?? String(dbData?.email ?? '')).toLowerCase();
  const claims = authUser?.customClaims ?? {};
  const claimRole = typeof claims.role === 'string' ? normalizeRole(claims.role) : null;
  const dbRole = typeof dbData?.role === 'string' ? normalizeRole(dbData.role) : null;
  const role: PlatformRole = dbRole ?? claimRole ?? 'counselor';
  const permissions =
    role === 'super_admin'
      ? [...ALL_PERMISSIONS]
      : sanitizePermissions(dbData?.permissions, role);
  const institutionId =
    (typeof dbData?.institutionId === 'string' && dbData.institutionId.trim()) ||
    (typeof claims.institutionId === 'string' && claims.institutionId.trim()) ||
    null;

  const rawCenterIds = Array.isArray(dbData?.centerIds)
    ? dbData.centerIds.map(String).filter(Boolean)
    : Array.isArray(claims.centerIds)
      ? claims.centerIds.map(String).filter(Boolean)
      : [];
  const centerIds =
    role === 'super_admin' && rawCenterIds.length === 0 ? [...DEFAULT_CENTER_IDS] : rawCenterIds;
  const centerNames = centerIds.map(
    (cid) => centerNameMap.get(cid) ?? centerIdToDisplayName(cid)
  );
  const primaryCenterId =
    typeof dbData?.primaryCenterId === 'string' && dbData.primaryCenterId.trim()
      ? dbData.primaryCenterId.trim()
      : centerIds[0] ?? null;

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
      (typeof dbData?.displayName === 'string' && dbData.displayName.trim()) ||
      authUser?.displayName ||
      email.split('@')[0] ||
      'User',
    role,
    permissions,
    institutionId,
    institutionName: institutionId ? institutionNameMap.get(institutionId) ?? institutionId : null,
    centerIds,
    centerNames,
    primaryCenterId,
    designation: typeof dbData?.designation === 'string' ? dbData.designation : undefined,
    phone: typeof dbData?.phone === 'string' ? dbData.phone : undefined,
    mustChangePassword: dbData?.mustChangePassword === true || claims.mustChangePassword === true,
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

  const [usersResult, usersSnap, instSnap, centersSnap] = await Promise.all([
    auth.listUsers(1000),
    db.collection('users').get(),
    db.collection('institutions').get(),
    db.collection('centers').get(),
  ]);

  const instMap = new Map<string, string>();
  for (const doc of instSnap.docs) {
    const data = doc.data();
    instMap.set(doc.id, String(data.name ?? doc.id));
  }

  const centerMap = new Map<string, string>();
  for (const doc of centersSnap.docs) {
    const data = doc.data();
    centerMap.set(doc.id, String(data.name ?? doc.id));
  }

  const dbMap = new Map<string, Record<string, unknown>>();
  for (const doc of usersSnap.docs) {
    dbMap.set(doc.id, doc.data());
  }

  const seenUids = new Set<string>();
  const merged: ManagedUserDto[] = [];

  for (const authUser of usersResult.users) {
    seenUids.add(authUser.uid);
    merged.push(mergeManagedUser(authUser, dbMap.get(authUser.uid) ?? null, instMap, centerMap));
  }

  for (const [uid, dbData] of dbMap.entries()) {
    if (!seenUids.has(uid)) {
      merged.push(mergeManagedUser(null, { ...dbData, uid }, instMap, centerMap));
    }
  }

  const visible =
    actor.role === 'super_admin'
      ? merged
      : merged.filter((u) => {
          if (actor.institutionId && u.institutionId && u.institutionId !== actor.institutionId) {
            return false;
          }
          if (actor.centerIds.length > 0 && u.centerIds.length > 0) {
            return u.centerIds.some((cid) => actor.centerIds.includes(cid));
          }
          return true;
        });

  return visible.sort((a, b) => {
    const rank: Record<PlatformRole, number> = {
      super_admin: 0,
      admin: 1,
      lead: 2,
      counselor: 3,
      viewer: 4,
    };
    if (rank[a.role] !== rank[b.role]) return rank[a.role] - rank[b.role];
    return a.email.localeCompare(b.email);
  });
}

export async function getManagedUserDetail(
  actor: AuthenticatedUser,
  uid: string
): Promise<ManagedUserDto> {
  const { auth, db } = requireAdminServices();
  const [authUser, userDoc, instSnap, centersSnap, studentsSnap] = await Promise.all([
    auth.getUser(uid).catch(() => null),
    db.doc(`users/${uid}`).get(),
    db.collection('institutions').get(),
    db.collection('centers').get(),
    db.collection(`users/${uid}/students`).count().get().catch(() => null),
  ]);

  if (!authUser && !userDoc.exists) {
    throw new AdminOperationError(404, 'USER_NOT_FOUND', 'User record does not exist.');
  }

  const instMap = new Map<string, string>();
  for (const doc of instSnap.docs) {
    instMap.set(doc.id, String(doc.data().name ?? doc.id));
  }
  const centerMap = new Map<string, string>();
  for (const doc of centersSnap.docs) {
    centerMap.set(doc.id, String(doc.data().name ?? doc.id));
  }

  const dto = mergeManagedUser(
    authUser,
    userDoc.exists ? (userDoc.data() as Record<string, unknown>) : null,
    instMap,
    centerMap
  );
  ensureInstitutionScope(actor, dto.institutionId, 'viewing user details');
  if (
    actor.role !== 'super_admin' &&
    actor.centerIds.length > 0 &&
    dto.centerIds.length > 0 &&
    !dto.centerIds.some((cid) => actor.centerIds.includes(cid))
  ) {
    throw new AdminOperationError(
      403,
      'CENTER_BOUNDARY',
      'Cross-center user access denied.'
    );
  }
  dto.studentCount = studentsSnap ? studentsSnap.data().count : 0;
  return dto;
}

export async function getAdminDashboardOverview(actor: AuthenticatedUser) {
  const { db } = requireAdminServices();
  const [users, institutions, centersSnap, invitations, logs] = await Promise.all([
    listAllManagedUsers(actor),
    listInstitutions(actor),
    db.collection('centers').get(),
    listInvitations(actor),
    listAuditLogs(actor, 12),
  ]);

  const centersList = centersSnap.docs
    .map((d) => ({ id: d.id, status: String(d.data()?.status ?? 'active') }))
    .filter((c) => actor.role === 'super_admin' || actor.centerIds.includes(c.id));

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
      totalCenters: centersList.length,
      activeCenters: centersList.filter((c) => c.status === 'active').length,
      recentUsers7d: users.filter((u) => {
        if (!u.createdAt || u.status === 'deleted') return false;
        return now - new Date(u.createdAt).getTime() <= sevenDaysMs;
      }).length,
      pendingInvitations: invitations.filter((inv) => inv.status === 'pending' || inv.status === 'sent').length,
    },
    recentActivity: logs,
    settingsDocExists: (await db.doc('platformConfig/security').get()).exists,
  };
}

export async function createInvitationOrUser(params: {
  actor: AuthenticatedUser;
  name: string;
  email: string;
  temporaryPassword?: string;
  institutionId: string | null;
  centerIds?: string[];
  primaryCenterId?: string | null;
  designation?: string;
  phone?: string;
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

  let requestedCenters = Array.isArray(params.centerIds)
    ? Array.from(new Set(params.centerIds.map((c) => c.trim()).filter(Boolean)))
    : [];

  if (requestedCenters.length === 0) {
    if (params.role === 'super_admin') {
      requestedCenters = [...DEFAULT_CENTER_IDS];
    } else if (params.actor.centerIds.length > 0) {
      requestedCenters = [params.actor.centerIds[0]];
    } else {
      requestedCenters = [DEFAULT_CENTER_IDS[0]];
    }
  }

  if (params.actor.role !== 'super_admin' && params.actor.centerIds.length > 0) {
    const unauthorizedCenter = requestedCenters.find((cid) => !params.actor.centerIds.includes(cid));
    if (unauthorizedCenter) {
      throw new AdminOperationError(
        403,
        'CENTER_ESCALATION_DENIED',
        `You cannot assign users to center ${unauthorizedCenter} outside your scope.`
      );
    }
  }

  // Validate requested centers exist and fetch readable names
  const centerNameMap = new Map<string, string>();
  const centerSnap = await db.collection('centers').get();
  for (const doc of centerSnap.docs) {
    centerNameMap.set(doc.id, String(doc.data()?.name ?? doc.id));
  }
  const centerNames = requestedCenters.map((cid) => centerNameMap.get(cid) ?? centerIdToDisplayName(cid));
  const primaryCenterId =
    params.primaryCenterId && requestedCenters.includes(params.primaryCenterId)
      ? params.primaryCenterId
      : requestedCenters[0] ?? null;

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

  // Revoke previous active pending/sent invitations for the same email
  const existingInvites = await db
    .collection('invitations')
    .where('email', '==', targetEmail)
    .get();
  for (const doc of existingInvites.docs) {
    const st = String(doc.data()?.status ?? '');
    if (st === 'pending' || st === 'sent') {
      await doc.ref.update({ status: 'revoked', revokedAt: now.toISOString() });
    }
  }

  let provisionedUid: string | null = null;

  if (params.provisionMethod === 'direct') {
    const existingUser = await auth.getUserByEmail(targetEmail).catch(() => null);
    if (existingUser) {
      throw new AdminOperationError(
        409,
        'USER_EXISTS',
        'A Firebase user with this email already exists.'
      );
    }

    const tempPass = params.temporaryPassword?.trim() || '';
    if (tempPass.length < 8) {
      throw new AdminOperationError(
        400,
        'TEMPORARY_PASSWORD_REQUIRED',
        'A temporary password of at least 8 characters is required when provisioning an account.'
      );
    }

    const createdUser = await auth.createUser({
      email: targetEmail,
      password: tempPass,
      displayName: params.name.trim(),
      emailVerified: false,
      disabled: false,
    });
    provisionedUid = createdUser.uid;
    await auth.setCustomUserClaims(createdUser.uid, {
      role: params.role,
      institutionId: effectiveInstitutionId,
      centerIds: requestedCenters,
      mustChangePassword: true,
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
        centerIds: requestedCenters,
        primaryCenterId,
        designation: params.designation?.trim() ?? '',
        phone: params.phone?.trim() ?? '',
        mustChangePassword: true,
        status: 'active',
        emailVerified: false,
        invitedBy: params.actor.uid,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
      { merge: true }
    );
  }

  const baseUrl = buildPublicAppUrl(params.req);
  const inviteUrl = `${baseUrl}/?inviteToken=${rawToken}`;

  const roleLabels: Record<PlatformRole, string> = {
    super_admin: 'Super Admin',
    admin: 'Administrator',
    lead: 'Team Lead',
    counselor: 'Admissions Counselor',
    viewer: 'Viewer',
  };

  const mailOutcome = await sendInvitationEmail({
    toEmail: targetEmail,
    recipientName: params.name.trim(),
    roleLabel: roleLabels[params.role],
    centerNames,
    inviteUrl,
    invitedByEmail: params.actor.email,
    expiresAtIso: expiresAt.toISOString(),
  });

  const initialInviteStatus: InvitationDto['status'] = mailOutcome.delivered ? 'sent' : 'pending';

  const inviteRef = await db.collection('invitations').add({
    email: targetEmail,
    name: params.name.trim(),
    uid: provisionedUid,
    institutionId: effectiveInstitutionId,
    institutionName,
    centerIds: requestedCenters,
    centerNames,
    designation: params.designation?.trim() ?? '',
    role: params.role,
    permissions: resolvedPerms,
    tokenHash,
    status: initialInviteStatus,
    emailDeliveryStatus: mailOutcome.status,
    invitedByUid: params.actor.uid,
    invitedByEmail: params.actor.email,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    acceptedAt: null,
    revokedAt: null,
  });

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
      centerIds: requestedCenters,
      institutionId: effectiveInstitutionId,
      provisionMethod: params.provisionMethod,
      emailDeliveryStatus: mailOutcome.status,
    },
  });

  return {
    invitationId: inviteRef.id,
    uid: provisionedUid,
    inviteUrl,
    expiresAt: expiresAt.toISOString(),
    status: initialInviteStatus,
    emailDeliveryStatus: mailOutcome.status,
  };
}

export async function updateManagedUser(params: {
  actor: AuthenticatedUser;
  uid: string;
  displayName?: string;
  institutionId?: string | null;
  centerIds?: string[];
  primaryCenterId?: string | null;
  designation?: string;
  phone?: string;
  role?: PlatformRole;
  status?: 'active' | 'disabled';
  mustChangePassword?: boolean;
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

  let nextCenterIds = target.centerIds;
  if (params.centerIds !== undefined) {
    const cleaned = Array.from(new Set(params.centerIds.map((c) => c.trim()).filter(Boolean)));
    if (params.actor.role !== 'super_admin' && params.actor.centerIds.length > 0) {
      const bad = cleaned.find((cid) => !params.actor.centerIds.includes(cid));
      if (bad) {
        throw new AdminOperationError(
          403,
          'CENTER_ESCALATION_DENIED',
          `Cannot assign center ${bad} outside your administrative scope.`
        );
      }
    }
    nextCenterIds = cleaned;
  }

  const nextPrimaryCenterId =
    params.primaryCenterId !== undefined
      ? params.primaryCenterId && nextCenterIds.includes(params.primaryCenterId)
        ? params.primaryCenterId
        : nextCenterIds[0] ?? null
      : target.primaryCenterId && nextCenterIds.includes(target.primaryCenterId)
        ? target.primaryCenterId
        : nextCenterIds[0] ?? null;

  const nextStatus = params.status ?? (target.status === 'deleted' ? 'active' : target.status);
  const nextPerms =
    nextRole === target.role
      ? target.permissions
      : [...ROLE_DEFAULT_PERMISSIONS[nextRole]];
  const nextMustChange =
    params.mustChangePassword !== undefined
      ? params.mustChangePassword
      : Boolean(target.mustChangePassword);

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
      centerIds: nextCenterIds,
      mustChangePassword: nextMustChange,
      disabled: nextStatus === 'disabled',
    });
    if (nextStatus === 'disabled' || nextRole !== target.role || params.centerIds !== undefined) {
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
      centerIds: nextCenterIds,
      primaryCenterId: nextPrimaryCenterId,
      ...(params.designation !== undefined ? { designation: params.designation.trim() } : {}),
      ...(params.phone !== undefined ? { phone: params.phone.trim() } : {}),
      mustChangePassword: nextMustChange,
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
      centerIds: target.centerIds,
      role: target.role,
      status: target.status,
    },
    after: {
      displayName: params.displayName?.trim() || target.displayName,
      institutionId: nextInstitutionId,
      centerIds: nextCenterIds,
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
  nextRole: 'lead' | 'counselor' | 'viewer';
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
    if ((status === 'pending' || status === 'sent') && new Date(expiresAt).getTime() < nowMs) {
      status = 'expired';
    }
    const centerIds = Array.isArray(d.centerIds) ? d.centerIds.map(String) : [];
    const centerNames = Array.isArray(d.centerNames)
      ? d.centerNames.map(String)
      : centerIds.map(centerIdToDisplayName);
    return {
      id: doc.id,
      email: String(d.email ?? ''),
      name: String(d.name ?? ''),
      institutionId: typeof d.institutionId === 'string' ? d.institutionId : null,
      institutionName: typeof d.institutionName === 'string' ? d.institutionName : null,
      centerIds,
      centerNames,
      designation: typeof d.designation === 'string' ? d.designation : undefined,
      role: normalizeRole(d.role),
      permissions: sanitizePermissions(d.permissions, normalizeRole(d.role)),
      status,
      emailDeliveryStatus:
        d.emailDeliveryStatus === 'sent' ||
        d.emailDeliveryStatus === 'not_configured' ||
        d.emailDeliveryStatus === 'failed'
          ? d.emailDeliveryStatus
          : undefined,
      invitedByUid: String(d.invitedByUid ?? ''),
      invitedByEmail: String(d.invitedByEmail ?? ''),
      createdAt: isoOrNull(d.createdAt) ?? new Date().toISOString(),
      expiresAt,
      acceptedAt: isoOrNull(d.acceptedAt),
      revokedAt: isoOrNull(d.revokedAt),
    };
  });

  const filtered =
    actor.role === 'super_admin'
      ? list
      : list.filter((i) => {
          if (actor.institutionId && i.institutionId && i.institutionId !== actor.institutionId) {
            return false;
          }
          if (actor.centerIds.length > 0 && i.centerIds.length > 0) {
            return i.centerIds.some((cid) => actor.centerIds.includes(cid));
          }
          return true;
        });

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
  const inviteUrl = `${buildPublicAppUrl(params.req)}/?inviteToken=${rawToken}`;
  const centerIds = Array.isArray(d.centerIds) ? d.centerIds.map(String) : [];
  const centerNames = Array.isArray(d.centerNames)
    ? d.centerNames.map(String)
    : centerIds.map(centerIdToDisplayName);
  const role = normalizeRole(d.role);

  const mailOutcome = await sendInvitationEmail({
    toEmail: String(d.email ?? ''),
    recipientName: String(d.name ?? ''),
    roleLabel: role.replace('_', ' '),
    centerNames,
    inviteUrl,
    invitedByEmail: params.actor.email,
    expiresAtIso: nextExpiry,
  });
  const nextStatus = mailOutcome.delivered ? 'sent' : 'pending';

  await ref.update({
    tokenHash: hashInvitationToken(rawToken),
    status: nextStatus,
    emailDeliveryStatus: mailOutcome.status,
    expiresAt: nextExpiry,
    revokedAt: null,
  });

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
    after: { expiresAt: nextExpiry, status: nextStatus },
  });

  return { id: params.id, inviteUrl, expiresAt: nextExpiry, status: nextStatus };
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
    if (inv.status !== 'pending' && inv.status !== 'sent') {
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
    const assignedCenterIds = Array.isArray(inv.centerIds)
      ? inv.centerIds.map(String).filter(Boolean)
      : [...DEFAULT_CENTER_IDS];
    const assignedDesignation = typeof inv.designation === 'string' ? inv.designation : '';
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
        centerIds: assignedCenterIds,
        primaryCenterId: assignedCenterIds[0] ?? null,
        ...(assignedDesignation ? { designation: assignedDesignation } : {}),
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
      centerIds: assignedCenterIds,
      acceptedAt,
    };
  });

  const authUser = await auth.getUser(params.actor.uid);
  await auth.setCustomUserClaims(params.actor.uid, {
    ...(authUser.customClaims ?? {}),
    role: result.role,
    institutionId: result.institutionId,
    centerIds: result.centerIds,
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
      allowPublicSignup: false,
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
      allowPublicSignup: false,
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
    allowPublicSignup: d.allowPublicSignup === true,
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
  centerIds: string[];
  primaryCenterId: string | null;
  designation?: string;
  phone?: string;
  mustChangePassword: boolean;
  authTime: number;
  isProtectedInitialSuperAdmin: boolean;
  adminCredentialsConfigured: boolean;
  authState:
    | 'authorized'
    | 'password_change_required'
    | 'pending_approval'
    | 'onboarding_required'
    | 'access_denied';
  profileExisted: boolean;
  statusMessage?: string;
}

export async function completeFirstLoginActivation(params: {
  actor: AuthenticatedUser;
  req?: Request;
}): Promise<SessionBootstrapResult> {
  const { auth, db } = requireAdminServices();
  const nowIso = new Date().toISOString();
  const userRef = db.doc(`users/${params.actor.uid}`);
  const snap = await userRef.get();
  if (!snap.exists) {
    throw new AdminOperationError(404, 'USER_NOT_FOUND', 'User profile not found.');
  }

  await userRef.set(
    {
      mustChangePassword: false,
      emailVerified: true,
      activatedAt: nowIso,
      updatedAt: nowIso,
    },
    { merge: true }
  );

  const authUser = await auth.getUser(params.actor.uid);
  await auth.updateUser(params.actor.uid, { emailVerified: true }).catch(() => {});
  await auth.setCustomUserClaims(params.actor.uid, {
    ...(authUser.customClaims ?? {}),
    role: params.actor.role,
    institutionId: params.actor.institutionId,
    centerIds: params.actor.centerIds,
    mustChangePassword: false,
    disabled: false,
  });

  // Mark pending/sent invitations for this email as accepted
  const emailLower = params.actor.email.trim().toLowerCase();
  if (emailLower) {
    const invSnap = await db.collection('invitations').where('email', '==', emailLower).get();
    for (const invDoc of invSnap.docs) {
      const st = String(invDoc.data()?.status ?? '');
      if (st === 'pending' || st === 'sent') {
        await invDoc.ref.update({
          status: 'accepted',
          acceptedAt: nowIso,
          acceptedByUid: params.actor.uid,
        });
      }
    }
  }

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'ACCOUNT_ACTIVATED',
    targetType: 'user',
    targetId: params.actor.uid,
    targetLabel: params.actor.email,
    status: 'success',
    requestId: params.req?.requestId,
    after: { mustChangePassword: false },
  });

  const updatedActor: AuthenticatedUser = {
    ...params.actor,
    mustChangePassword: false,
    emailVerified: true,
  };
  return bootstrapUserSessionOnLogin(updatedActor, params.req);
}

/**
 * Idempotently verifies an authenticated user's server-side profile while enforcing
 * admin-only provisioning (blocking public/unapproved Google or email registrations).
 */
export async function bootstrapUserSessionOnLogin(
  actor: AuthenticatedUser,
  req?: Request
): Promise<SessionBootstrapResult> {
  if (!hasAdminServiceAccountCredentials()) {
    return {
      ...actor,
      adminCredentialsConfigured: false,
      authState: actor.mustChangePassword ? 'password_change_required' : 'authorized',
      profileExisted: false,
    };
  }

  const { auth, db } = requireAdminServices();
  const settings = await getPlatformSecuritySettings();
  const emailLower = actor.email.trim().toLowerCase();
  const emailDomain = emailLower.includes('@') ? emailLower.split('@')[1] : '';

  let pendingInviteDoc: { id: string; data: Record<string, unknown> } | null = null;
  if (emailLower) {
    const invSnap = await db.collection('invitations').where('email', '==', emailLower).get();
    const nowMs = Date.now();
    for (const d of invSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      const st = String(data.status ?? '');
      const exp = isoOrNull(data.expiresAt);
      if ((st === 'pending' || st === 'sent') && (!exp || new Date(exp).getTime() >= nowMs)) {
        pendingInviteDoc = { id: d.id, data };
        break;
      }
    }
  }
  const hasPendingInvite = Boolean(pendingInviteDoc);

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
          centerIds: [] as string[],
          primaryCenterId: null as string | null,
          mustChangePassword: false,
          designation: undefined as string | undefined,
          phone: undefined as string | undefined,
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
          centerIds: [] as string[],
          primaryCenterId: null as string | null,
          mustChangePassword: false,
          designation: undefined as string | undefined,
          phone: undefined as string | undefined,
          isProtected: false,
          statusMessage:
            'Your account is awaiting administrator approval before accessing CounselIQ.',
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

      const existingCenterIds = Array.isArray(data.centerIds)
        ? data.centerIds.map(String).filter(Boolean)
        : [];
      const resolvedCenters =
        existingCenterIds.length > 0 ? existingCenterIds : [...DEFAULT_CENTER_IDS];
      const resolvedPrimaryCenter =
        typeof data.primaryCenterId === 'string' && resolvedCenters.includes(data.primaryCenterId)
          ? data.primaryCenterId
          : resolvedCenters[0] ?? null;
      const mustChange = data.mustChangePassword === true;

      const patch: Record<string, unknown> = {
        emailVerified: actor.emailVerified,
        updatedAt: nowIso,
      };
      if (!data.role) patch.role = resolvedRole;
      if (existingCenterIds.length === 0) {
        patch.centerIds = resolvedCenters;
        patch.primaryCenterId = resolvedPrimaryCenter;
      }
      if (data.mustChangePassword === undefined) {
        patch.mustChangePassword = false;
      }

      tx.set(userRef, patch, { merge: true });

      return {
        authState: mustChange ? ('password_change_required' as const) : ('authorized' as const),
        profileExisted: true,
        role: resolvedRole,
        permissions: resolvedPerms,
        institutionId: resolvedInst,
        centerIds: resolvedCenters,
        primaryCenterId: resolvedPrimaryCenter,
        mustChangePassword: mustChange,
        designation: typeof data.designation === 'string' ? data.designation : undefined,
        phone: typeof data.phone === 'string' ? data.phone : undefined,
        isProtected: data.isProtectedInitialSuperAdmin === true,
      };
    }

    // Unprovisioned account: strictly block public self-registration and unauthorized Google logins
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
        centerIds: [] as string[],
        primaryCenterId: null as string | null,
        mustChangePassword: false,
        designation: undefined as string | undefined,
        phone: undefined as string | undefined,
        isProtected: false,
        statusMessage: 'Your email domain is not authorized for this CounselIQ workspace.',
      };
    }

    if (!settings.allowPublicSignup && !hasPendingInvite && !isExistingPrivileged) {
      return {
        authState: 'access_denied' as const,
        profileExisted: false,
        role: 'viewer' as PlatformRole,
        permissions: [] as AdminPermission[],
        institutionId: null as string | null,
        centerIds: [] as string[],
        primaryCenterId: null as string | null,
        mustChangePassword: false,
        designation: undefined as string | undefined,
        phone: undefined as string | undefined,
        isProtected: false,
        statusMessage:
          'Account creation is restricted to Administrators. Your email has not been provisioned for CounselIQ.',
      };
    }

    const invData = pendingInviteDoc?.data;
    const initialRole: PlatformRole = isExistingPrivileged
      ? actor.role
      : invData?.role
        ? normalizeRole(invData.role)
        : 'counselor';
    const initialPerms = sanitizePermissions(invData?.permissions ?? actor.permissions, initialRole);
    const initialCenters =
      Array.isArray(invData?.centerIds) && invData.centerIds.length > 0
        ? invData.centerIds.map(String)
        : [...DEFAULT_CENTER_IDS];
    const initialInstId =
      typeof invData?.institutionId === 'string' ? invData.institutionId : actor.institutionId ?? null;

    tx.set(userRef, {
      uid: actor.uid,
      email: emailLower,
      displayName: String(invData?.name || actor.displayName || emailLower.split('@')[0] || 'Counselor'),
      photoURL: '',
      role: initialRole,
      permissions: initialPerms,
      institutionId: initialInstId,
      centerIds: initialCenters,
      primaryCenterId: initialCenters[0] ?? null,
      designation: typeof invData?.designation === 'string' ? invData.designation : '',
      mustChangePassword: false,
      status: 'active',
      emailVerified: actor.emailVerified,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: FieldValue.serverTimestamp(),
    });

    if (pendingInviteDoc) {
      tx.update(db.doc(`invitations/${pendingInviteDoc.id}`), {
        status: 'accepted',
        acceptedAt: nowIso,
        acceptedByUid: actor.uid,
      });
    }

    return {
      authState: 'authorized' as const,
      profileExisted: false,
      role: initialRole,
      permissions: initialPerms,
      institutionId: initialInstId,
      centerIds: initialCenters,
      primaryCenterId: initialCenters[0] ?? null,
      mustChangePassword: false,
      designation: typeof invData?.designation === 'string' ? invData.designation : undefined,
      phone: undefined as string | undefined,
      isProtected: false,
    };
  });

  if (outcome.authState === 'authorized' && !outcome.profileExisted) {
    await auth
      .setCustomUserClaims(actor.uid, {
        role: outcome.role,
        institutionId: outcome.institutionId,
        centerIds: outcome.centerIds,
        mustChangePassword: false,
        disabled: false,
      })
      .catch(() => {});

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
        centerIds: outcome.centerIds,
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
    centerIds: outcome.centerIds,
    primaryCenterId: outcome.primaryCenterId,
    designation: outcome.designation,
    phone: outcome.phone,
    mustChangePassword: outcome.mustChangePassword,
    authTime: actor.authTime,
    isProtectedInitialSuperAdmin: outcome.isProtected,
    adminCredentialsConfigured: true,
    authState: outcome.authState,
    profileExisted: outcome.profileExisted,
    statusMessage: outcome.statusMessage,
  };
}
