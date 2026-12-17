import crypto from 'crypto';
import type { Request } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import {
  getFirebaseAdminApp,
  getSafeFirestore,
  hasAdminServiceAccountCredentials,
  invalidateAuthUserCache,
  withTimeout,
  type AuthenticatedUser,
} from './auth.js';
import { emitCacheInvalidate, onCacheInvalidate, TtlCache } from './cache.js';
import {
  DEFAULT_SEED_CENTERS,
  campusNameToCenterId,
  centerIdToDisplayName,
  hasPermission,
  normalizeRole,
  type PlatformRole,
} from './permissions.js';
import { AdminOperationError, writeAuditLog } from './adminStore.js';
import type {
  BulkImportCommitResponse,
  BulkImportRowInput,
  BulkImportValidatedRow,
  BulkImportValidateResponse,
  CallRecord,
  CenterRecord,
  CommitmentItem,
  LeadTemperature,
  RecordingSessionRecord,
  StudentProfile,
  TaskPriority,
  TaskRecord,
  TaskStatus,
} from '../src/types.js';
import {
  isMismatchedLegacySeedCall,
  isSeededDemoCallRecord,
  isSeededDemoLeadRecord,
  RESERVED_DEMO_STUDENT_IDS,
} from '../src/utils/callIsolation.js';

function getDb(): Firestore {
  if (!hasAdminServiceAccountCredentials()) {
    throw new AdminOperationError(
      503,
      'ADMIN_CREDENTIALS_MISSING',
      'Firebase Admin credentials are required for multi-center workspace operations.'
    );
  }
  return getSafeFirestore(getFirebaseAdminApp());
}

function isTransientFirestoreError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === 8 || code === 4 || code === 10 || code === 14) return true;
  if (
    typeof code === 'string' &&
    /resource-exhausted|deadline-exceeded|unavailable|aborted/i.test(code)
  ) {
    return true;
  }
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /RESOURCE_EXHAUSTED|Quota exceeded|DEADLINE_EXCEEDED|timed out|UNAVAILABLE/i.test(message);
}

let defaultCentersSeeded = false;
const CENTERS_CACHE_TTL_MS = 60_000;
const DIRECTORY_CACHE_TTL_MS = 60_000;
const WORKSPACE_DATA_CACHE_TTL_MS = 25_000;
const syncedLegacyUids = new Set<string>();

interface DirectoryUserRow {
  uid: string;
  name: string;
  email: string;
  role: PlatformRole;
  centerIds: string[];
  designation: string;
  teamLeadUid: string | null;
  teamLeadName: string | null;
  status: string;
}

const centersListCache = new TtlCache<CenterRecord[]>(CENTERS_CACHE_TTL_MS, 2);
const usersDirectoryCache = new TtlCache<DirectoryUserRow[]>(DIRECTORY_CACHE_TTL_MS, 2);
const leadsAndCallsCache = new TtlCache<{ leads: StudentProfile[]; calls: CallRecord[] }>(
  WORKSPACE_DATA_CACHE_TTL_MS,
  64
);
const tasksListCache = new TtlCache<TaskRecord[]>(WORKSPACE_DATA_CACHE_TTL_MS, 64);

onCacheInvalidate(['users'], () => {
  usersDirectoryCache.invalidate();
  centersListCache.invalidate();
});
onCacheInvalidate(['centers'], () => {
  centersListCache.invalidate();
});
onCacheInvalidate(['leads'], () => {
  leadsAndCallsCache.invalidate();
});
onCacheInvalidate(['tasks'], () => {
  tasksListCache.invalidate();
});

function invalidateCentersCache(): void {
  centersListCache.invalidate();
  emitCacheInvalidate('centers');
}

async function getRawUsersDirectory(db: Firestore): Promise<DirectoryUserRow[]> {
  return usersDirectoryCache.getOrLoad('all', async () => {
    const snap = await withTimeout(
      db.collection('users').limit(500).get(),
      8000,
      'getRawUsersDirectory'
    );
    const nameMap = new Map<string, string>();
    for (const doc of snap.docs) {
      const d = doc.data() as Record<string, unknown>;
      if (String(d.status ?? 'active') !== 'deleted') {
        nameMap.set(doc.id, String(d.displayName ?? d.email ?? doc.id));
      }
    }
    return snap.docs.map((doc) => {
      const d = doc.data() as Record<string, unknown>;
      const role = normalizeRole(d.role);
      const rawLeadUid =
        role === 'counselor' && typeof d.teamLeadUid === 'string' && d.teamLeadUid.trim()
          ? d.teamLeadUid.trim()
          : null;
      return {
        uid: doc.id,
        name: String(d.displayName ?? d.email ?? doc.id),
        email: String(d.email ?? ''),
        role,
        centerIds: Array.isArray(d.centerIds) ? d.centerIds.map(String) : [],
        designation: typeof d.designation === 'string' ? d.designation : '',
        teamLeadUid: rawLeadUid,
        teamLeadName: rawLeadUid
          ? nameMap.get(rawLeadUid) ?? (typeof d.teamLeadName === 'string' ? d.teamLeadName : null)
          : null,
        status: String(d.status ?? 'active'),
      };
    });
  });
}

function normalizeIstTodayIso(): string {
  const istMs = Date.now() + 330 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function computeEffectiveTaskStatus(task: TaskRecord): TaskStatus {
  if (task.status === 'completed') return 'completed';
  const due = (task.dueDate ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(due)) {
    const todayIst = normalizeIstTodayIso();
    if (due < todayIst) {
      return 'overdue';
    }
    if (due === todayIst && task.dueTime && /^\d{2}:\d{2}$/.test(task.dueTime)) {
      const istNow = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(11, 16);
      if (task.dueTime < istNow) {
        return 'overdue';
      }
    }
  }
  return task.status;
}

export function canActorAccessCenter(actor: AuthenticatedUser, centerId: string): boolean {
  if (actor.role === 'super_admin') return true;
  if (!centerId) return false;
  return actor.centerIds.includes(centerId);
}

export function assertActorCanAccessCenter(
  actor: AuthenticatedUser,
  centerId: string,
  actionLabel: string
): void {
  if (!canActorAccessCenter(actor, centerId)) {
    throw new AdminOperationError(
      403,
      'CENTER_ACCESS_DENIED',
      `You do not have permission to ${actionLabel} for center ${centerId}.`
    );
  }
}

/**
 * Idempotently seeds the 4 baseline approved counseling centers (`Bengaluru`, `Lucknow`, `Noida`, `Pune`)
 * without overwriting any edits made by Super Admin.
 */
export async function ensureDefaultCentersSeeded(): Promise<void> {
  if (defaultCentersSeeded || !hasAdminServiceAccountCredentials()) return;
  const db = getDb();
  const snap = await withTimeout(
    db.collection('centers').limit(1).get(),
    6000,
    'ensureDefaultCentersSeeded'
  );
  if (!snap.empty) {
    defaultCentersSeeded = true;
    return;
  }

  const now = new Date().toISOString();
  const batch = db.batch();
  for (const seed of DEFAULT_SEED_CENTERS) {
    batch.set(
      db.doc(`centers/${seed.id}`),
      {
        ...seed,
        status: 'active',
        adminUids: [],
        createdAt: now,
        updatedAt: now,
        createdBy: 'system-seed',
      },
      { merge: true }
    );
  }
  await withTimeout(batch.commit(), 8000, 'seedDefaultCenters');
  defaultCentersSeeded = true;
  invalidateCentersCache();
}

export async function listAuthorizedCenters(actor: AuthenticatedUser): Promise<CenterRecord[]> {
  await ensureDefaultCentersSeeded();
  const db = getDb();
  const allCenters = await centersListCache.getOrLoad('all', async () => {
    const [centersSnap, directoryUsers] = await withTimeout(
      Promise.all([
        db.collection('centers').limit(100).get(),
        getRawUsersDirectory(db),
      ]),
      8000,
      'listAuthorizedCenters'
    );

    const userCountMap = new Map<string, number>();
    for (const u of directoryUsers) {
      if (u.status === 'deleted') continue;
      for (const cid of u.centerIds) {
        if (typeof cid === 'string' && cid.trim()) {
          userCountMap.set(cid, (userCountMap.get(cid) ?? 0) + 1);
        }
      }
    }

    return centersSnap.docs.map((doc) => {
      const d = doc.data() as Record<string, unknown>;
      return {
        id: doc.id,
        code: String(d.code ?? doc.id.toUpperCase()),
        name: String(d.name ?? doc.id),
        location: String(d.location ?? ''),
        description: String(d.description ?? ''),
        contactEmail: String(d.contactEmail ?? ''),
        contactPhone: String(d.contactPhone ?? ''),
        status: d.status === 'inactive' ? 'inactive' : 'active',
        adminUids: Array.isArray(d.adminUids) ? d.adminUids.map(String) : [],
        userCount: userCountMap.get(doc.id) ?? 0,
        createdAt: String(d.createdAt ?? new Date().toISOString()),
        updatedAt: String(d.updatedAt ?? new Date().toISOString()),
        createdBy: String(d.createdBy ?? ''),
      };
    });
  });

  const visible =
    actor.role === 'super_admin'
      ? allCenters
      : allCenters.filter((c) => actor.centerIds.includes(c.id));

  return visible.sort((a, b) => a.name.localeCompare(b.name));
}

export async function createCenterRecord(params: {
  actor: AuthenticatedUser;
  name: string;
  code: string;
  location: string;
  description?: string;
  contactEmail?: string;
  contactPhone?: string;
  status?: 'active' | 'inactive';
  adminUids?: string[];
  req?: Request;
}): Promise<CenterRecord> {
  if (params.actor.role !== 'super_admin') {
    throw new AdminOperationError(
      403,
      'SUPER_ADMIN_REQUIRED',
      'Only a Super Admin can create new counseling centers.'
    );
  }
  await ensureDefaultCentersSeeded();
  const db = getDb();

  const codeUpper = params.code.trim().toUpperCase();
  const existingByCode = await db
    .collection('centers')
    .where('code', '==', codeUpper)
    .limit(1)
    .get();
  if (!existingByCode.empty) {
    throw new AdminOperationError(
      409,
      'CENTER_CODE_EXISTS',
      `Center code ${codeUpper} is already in use.`
    );
  }

  const slug = params.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  let docId = `ctr_${slug || codeUpper.toLowerCase()}`;
  const existingDoc = await db.doc(`centers/${docId}`).get();
  if (existingDoc.exists) {
    docId = `${docId}_${crypto.randomBytes(2).toString('hex')}`;
  }

  const now = new Date().toISOString();
  const payload: Omit<CenterRecord, 'userCount'> = {
    id: docId,
    code: codeUpper,
    name: params.name.trim(),
    location: params.location.trim(),
    description: params.description?.trim() ?? '',
    contactEmail: params.contactEmail?.trim() ?? '',
    contactPhone: params.contactPhone?.trim() ?? '',
    status: params.status === 'inactive' ? 'inactive' : 'active',
    adminUids: params.adminUids ?? [],
    createdAt: now,
    updatedAt: now,
    createdBy: params.actor.uid,
  };

  await db.doc(`centers/${docId}`).set(payload);
  invalidateCentersCache();

  // Sync adminUids center assignment cleanly
  if (payload.adminUids.length > 0) {
    const batch = db.batch();
    for (const adminUid of payload.adminUids) {
      const userSnap = await db.doc(`users/${adminUid}`).get();
      if (userSnap.exists) {
        const prevIds = Array.isArray(userSnap.data()?.centerIds)
          ? (userSnap.data()?.centerIds as string[])
          : [];
        if (!prevIds.includes(docId)) {
          batch.update(db.doc(`users/${adminUid}`), {
            centerIds: [...prevIds, docId],
            updatedAt: now,
          });
        }
      }
    }
    await batch.commit();
  }

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'CENTER_CREATED',
    targetType: 'center',
    targetId: docId,
    targetLabel: `${payload.name} (${payload.code})`,
    status: 'success',
    requestId: params.req?.requestId,
    after: { code: payload.code, name: payload.name, status: payload.status },
  });

  return { ...payload, userCount: payload.adminUids.length };
}

export async function updateCenterRecord(params: {
  actor: AuthenticatedUser;
  centerId: string;
  patch: Partial<{
    name: string;
    code: string;
    location: string;
    description: string;
    contactEmail: string;
    contactPhone: string;
    status: 'active' | 'inactive';
    adminUids: string[];
  }>;
  req?: Request;
}): Promise<CenterRecord> {
  if (params.actor.role !== 'super_admin') {
    assertActorCanAccessCenter(params.actor, params.centerId, 'edit center');
    if (!hasPermission(params.actor.role, params.actor.permissions, 'centers.edit')) {
      throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Missing centers.edit permission.');
    }
    if (params.patch.status !== undefined) {
      throw new AdminOperationError(
        403,
        'SUPER_ADMIN_REQUIRED',
        'Only a Super Admin can activate or deactivate centers.'
      );
    }
  }

  const db = getDb();
  const ref = db.doc(`centers/${params.centerId}`);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AdminOperationError(404, 'CENTER_NOT_FOUND', 'Center not found.');
  }
  const prev = snap.data() as Record<string, unknown>;
  const now = new Date().toISOString();

  if (params.patch.code !== undefined) {
    const nextCode = params.patch.code.trim().toUpperCase();
    if (nextCode !== prev.code) {
      const dup = await db.collection('centers').where('code', '==', nextCode).limit(1).get();
      if (!dup.empty && dup.docs[0].id !== params.centerId) {
        throw new AdminOperationError(409, 'CENTER_CODE_EXISTS', `Center code ${nextCode} already exists.`);
      }
    }
  }

  const updateFields: Record<string, unknown> = { updatedAt: now };
  if (params.patch.name !== undefined) updateFields.name = params.patch.name.trim();
  if (params.patch.code !== undefined) updateFields.code = params.patch.code.trim().toUpperCase();
  if (params.patch.location !== undefined) updateFields.location = params.patch.location.trim();
  if (params.patch.description !== undefined) updateFields.description = params.patch.description.trim();
  if (params.patch.contactEmail !== undefined) updateFields.contactEmail = params.patch.contactEmail.trim();
  if (params.patch.contactPhone !== undefined) updateFields.contactPhone = params.patch.contactPhone.trim();
  if (params.patch.status !== undefined) updateFields.status = params.patch.status;
  if (params.patch.adminUids !== undefined) updateFields.adminUids = params.patch.adminUids;

  await ref.set(updateFields, { merge: true });
  invalidateCentersCache();

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: params.patch.status === 'inactive' ? 'CENTER_DEACTIVATED' : 'CENTER_UPDATED',
    targetType: 'center',
    targetId: params.centerId,
    targetLabel: String(updateFields.name ?? prev.name ?? params.centerId),
    status: 'success',
    requestId: params.req?.requestId,
    before: { name: prev.name, code: prev.code, status: prev.status },
    after: updateFields,
  });

  const centers = await listAuthorizedCenters(params.actor);
  const found = centers.find((c) => c.id === params.centerId);
  if (!found) {
    throw new AdminOperationError(404, 'CENTER_NOT_FOUND', 'Center not found after update.');
  }
  return found;
}

export async function archiveCenterIfUnused(params: {
  actor: AuthenticatedUser;
  centerId: string;
  req?: Request;
}): Promise<void> {
  if (params.actor.role !== 'super_admin') {
    throw new AdminOperationError(403, 'SUPER_ADMIN_REQUIRED', 'Only a Super Admin can delete centers.');
  }
  const db = getDb();
  const [usersUsing, leadsUsing] = await Promise.all([
    db.collection('users').where('centerIds', 'array-contains', params.centerId).limit(1).get(),
    db.collection('leads').where('centerId', '==', params.centerId).limit(1).get(),
  ]);

  if (!usersUsing.empty || !leadsUsing.empty) {
    throw new AdminOperationError(
      409,
      'CENTER_IN_USE',
      'Cannot delete a center with assigned users or existing student leads. Deactivate the center or reassign records first.'
    );
  }

  await db.doc(`centers/${params.centerId}`).delete();
  invalidateCentersCache();
  await writeAuditLog({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: 'CENTER_DELETED',
    targetType: 'center',
    targetId: params.centerId,
    targetLabel: params.centerId,
    status: 'success',
    requestId: params.req?.requestId,
  });
}

/**
 * Safely copies legacy `users/{uid}/students` and `calls` into top-level `leads` & `calls`
 * on first access without modifying or removing any existing user subcollections.
 */
export async function syncLegacyUserRecordsToSharedCollections(actor: AuthenticatedUser): Promise<void> {
  if (actor.legacySynced || syncedLegacyUids.has(actor.uid) || !hasAdminServiceAccountCredentials()) {
    syncedLegacyUids.add(actor.uid);
    return;
  }
  await ensureDefaultCentersSeeded();
  const db = getDb();

  const [legacyStudents, legacyCalls] = await withTimeout(
    Promise.all([
      db.collection(`users/${actor.uid}/students`).limit(200).get(),
      db.collection(`users/${actor.uid}/calls`).limit(150).get(),
    ]),
    8000,
    'syncLegacy.listSubcollections'
  );

  if (legacyStudents.empty && legacyCalls.empty) {
    syncedLegacyUids.add(actor.uid);
    void db.doc(`users/${actor.uid}`).set({ legacySyncedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
    invalidateAuthUserCache(actor.uid);
    return;
  }

  const studentRefs = legacyStudents.docs.map((docSnap) =>
    db.doc(`leads/${actor.uid.slice(0, 6)}_${docSnap.id}`)
  );
  const callRefs = legacyCalls.docs.map((docSnap) =>
    db.doc(`calls/${actor.uid.slice(0, 6)}_${docSnap.id}`)
  );

  const existingSnaps =
    studentRefs.length + callRefs.length > 0
      ? await withTimeout(
          db.getAll(...studentRefs, ...callRefs),
          8000,
          'syncLegacy.getAll'
        )
      : [];
  const existingSet = new Set(existingSnaps.filter((s) => s.exists).map((s) => s.ref.path));

  const batch = db.batch();
  let writes = 0;

  for (const docSnap of legacyStudents.docs) {
    const s = docSnap.data() as StudentProfile;
    // Never copy seeded demo students (Aarav, Diya, Rohan, Sneha, Kabir, Ananya) into production leads
    if (isSeededDemoLeadRecord(docSnap.id, s)) continue;
    const centerId = s.centerId || campusNameToCenterId(s.campus);
    const sharedId = `${actor.uid.slice(0, 6)}_${docSnap.id}`;
    if (!existingSet.has(`leads/${sharedId}`)) {
      batch.set(db.doc(`leads/${sharedId}`), {
        ...s,
        id: sharedId,
        legacyStudentId: docSnap.id,
        centerId,
        campus: centerIdToDisplayName(centerId),
        assignedCounselorUid: s.assignedCounselorUid || actor.uid,
        ownerUid: actor.uid,
      });
      writes += 1;
    }
  }

  for (const docSnap of legacyCalls.docs) {
    const c = docSnap.data() as CallRecord;
    // Never copy seeded demo calls (CALL-501..504) into production calls
    if (isSeededDemoCallRecord(docSnap.id, c.studentId)) continue;
    const centerId = c.centerId || campusNameToCenterId(c.campus);
    const sharedCallId = `${actor.uid.slice(0, 6)}_${docSnap.id}`;
    const sharedStudentId = `${actor.uid.slice(0, 6)}_${c.studentId}`;
    if (!existingSet.has(`calls/${sharedCallId}`)) {
      batch.set(db.doc(`calls/${sharedCallId}`), {
        ...c,
        id: sharedCallId,
        studentId: sharedStudentId,
        centerId,
        campus: centerIdToDisplayName(centerId),
        counselorUid: c.counselorUid || actor.uid,
      });
      writes += 1;
    }
  }

  if (writes > 0) {
    await withTimeout(batch.commit(), 8000, 'syncLegacy.batchCommit');
    leadsAndCallsCache.invalidate();
    emitCacheInvalidate('leads');
  }
  syncedLegacyUids.add(actor.uid);
  void db.doc(`users/${actor.uid}`).set({ legacySyncedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
  invalidateAuthUserCache(actor.uid);
}

export async function listAuthorizedLeadsAndCalls(
  actor: AuthenticatedUser,
  filterCenterId?: string
): Promise<{ leads: StudentProfile[]; calls: CallRecord[] }> {
  await ensureDefaultCentersSeeded();
  if (filterCenterId && filterCenterId !== 'all') {
    assertActorCanAccessCenter(actor, filterCenterId, 'filter leads');
  }

  const cacheKey = `${actor.uid}::${actor.role}::${actor.centerIds.slice().sort().join(',')}::${filterCenterId ?? 'all'}`;
  return leadsAndCallsCache.getOrLoad(cacheKey, async () => {
    const db = getDb();
    let leadQuery: FirebaseFirestore.Query = db.collection('leads');
    let callQuery: FirebaseFirestore.Query = db.collection('calls');

    if (actor.role !== 'super_admin') {
      if (actor.centerIds.length === 0) {
        return { leads: [], calls: [] };
      }
      const scopedCenters =
        filterCenterId && filterCenterId !== 'all'
          ? [filterCenterId]
          : actor.centerIds.slice(0, 30);
      leadQuery = leadQuery.where('centerId', 'in', scopedCenters);
      callQuery = callQuery.where('centerId', 'in', scopedCenters);
    } else if (filterCenterId && filterCenterId !== 'all') {
      leadQuery = leadQuery.where('centerId', '==', filterCenterId);
      callQuery = callQuery.where('centerId', '==', filterCenterId);
    }

    const [leadSnap, callSnap] = await Promise.all([
      leadQuery.limit(250).get(),
      callQuery.limit(150).get(),
    ]);

    let leads = leadSnap.docs
      .map((d) => ({ ...(d.data() as StudentProfile & { legacyStudentId?: string }), id: d.id }))
      .filter((l) => !isSeededDemoLeadRecord(l.id, l));
    let calls = callSnap.docs
      .map((d) => ({ ...(d.data() as CallRecord), id: d.id }))
      .filter((c) => !isSeededDemoCallRecord(c.id, c.studentId));

    // Counselors only access leads assigned to or created/owned by them within their assigned centers
    if (actor.role === 'counselor' && !hasPermission(actor.role, actor.permissions, 'leads.view_center')) {
      leads = leads.filter(
        (l) => l.assignedCounselorUid === actor.uid || l.ownerUid === actor.uid
      );
      const allowedIds = new Set(leads.map((l) => l.id));
      calls = calls.filter(
        (c) => Boolean(c.studentId) && allowedIds.has(c.studentId)
      );
    }

    const leadById = new Map(leads.map((l) => [l.id, l]));
    calls = calls.filter((c) => {
      if (!c.studentId) return false;
      const ownerLead = leadById.get(c.studentId);
      if (!ownerLead) return false;
      return !isMismatchedLegacySeedCall(c, ownerLead);
    });

    calls.sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
    return { leads, calls };
  });
}

export async function getAuthorizedLeadById(
  actor: AuthenticatedUser,
  leadId: string
): Promise<StudentProfile> {
  const db = getDb();
  const snap = await db.doc(`leads/${leadId}`).get();
  if (!snap.exists) {
    throw new AdminOperationError(404, 'LEAD_NOT_FOUND', 'Student/lead record not found.');
  }
  const lead = { ...(snap.data() as StudentProfile), id: snap.id };
  const centerId = lead.centerId || campusNameToCenterId(lead.campus);
  assertActorCanAccessCenter(actor, centerId, 'access lead record');

  if (
    actor.role === 'counselor' &&
    !hasPermission(actor.role, actor.permissions, 'leads.view_center') &&
    lead.assignedCounselorUid !== actor.uid &&
    lead.ownerUid !== actor.uid
  ) {
    throw new AdminOperationError(
      403,
      'LEAD_ACCESS_DENIED',
      'You are not authorized to access another counselor’s lead.'
    );
  }
  return lead;
}

async function resolveAuthorizedAssignee(
  db: Firestore,
  params: {
    actor: AuthenticatedUser;
    targetUid: string;
    centerId: string;
    mode: 'lead' | 'task';
  }
): Promise<{ uid: string; name: string; role: PlatformRole; teamLeadUid: string | null }> {
  const { actor, targetUid, centerId, mode } = params;
  const userSnap = await db.doc(`users/${targetUid}`).get();
  if (!userSnap.exists) {
    throw new AdminOperationError(404, 'ASSIGNEE_NOT_FOUND', 'Selected user account was not found.');
  }
  const uData = userSnap.data() as Record<string, unknown>;
  const uStatus = String(uData.status ?? 'active');
  if (uStatus === 'disabled' || uStatus === 'deleted') {
    throw new AdminOperationError(
      400,
      'ASSIGNEE_INACTIVE',
      'Cannot assign records to a disabled or deleted user.'
    );
  }

  const uRole = normalizeRole(uData.role);
  if (uRole === 'viewer') {
    throw new AdminOperationError(400, 'INVALID_ASSIGNEE_ROLE', 'Viewer accounts cannot own records or tasks.');
  }

  const uCenters = Array.isArray(uData.centerIds) ? uData.centerIds.map(String) : [];
  if (uRole !== 'super_admin' && !uCenters.includes(centerId)) {
    throw new AdminOperationError(
      403,
      'ASSIGNEE_CENTER_MISMATCH',
      'Selected user is not assigned to this counseling center.'
    );
  }

  const uTeamLeadUid =
    uRole === 'counselor' && typeof uData.teamLeadUid === 'string' && uData.teamLeadUid.trim()
      ? uData.teamLeadUid.trim()
      : null;

  if (mode === 'lead') {
    if (actor.role === 'lead' && userSnap.id !== actor.uid) {
      if (uRole !== 'counselor' || uTeamLeadUid !== actor.uid) {
        throw new AdminOperationError(
          403,
          'TEAM_SCOPE_DENIED',
          'Team Leads can only assign leads to themselves or counselors reporting to their team.'
        );
      }
    } else if (
      actor.role === 'counselor' &&
      !hasPermission(actor.role, actor.permissions, 'leads.edit') &&
      userSnap.id !== actor.uid
    ) {
      throw new AdminOperationError(
        403,
        'PERMISSION_DENIED',
        'Counselors cannot reassign leads to other staff without edit permission.'
      );
    }
    if (uRole !== 'counselor' && uRole !== 'lead' && userSnap.id !== actor.uid) {
      throw new AdminOperationError(
        400,
        'INVALID_ASSIGNEE_ROLE',
        'Student leads can only be assigned to active Counselors or Team Leads.'
      );
    }
  } else if (mode === 'task') {
    if (actor.role === 'lead') {
      if (uRole !== 'counselor' || uTeamLeadUid !== actor.uid) {
        throw new AdminOperationError(
          403,
          'TEAM_SCOPE_DENIED',
          'Team Leads can assign tasks only to active counselors under their own team.'
        );
      }
    } else if (
      actor.role === 'counselor' &&
      !hasPermission(actor.role, actor.permissions, 'tasks.assign') &&
      userSnap.id !== actor.uid
    ) {
      throw new AdminOperationError(
        403,
        'PERMISSION_DENIED',
        'Counselors cannot assign tasks to other staff members.'
      );
    }
  }

  return {
    uid: userSnap.id,
    name: String(uData.displayName ?? uData.email ?? userSnap.id),
    role: uRole,
    teamLeadUid: uTeamLeadUid,
  };
}

export async function createCenterLead(params: {
  actor: AuthenticatedUser;
  input: {
    id?: string;
    profileCategory: 'existing' | 'lead';
    name: string;
    parentName: string;
    phone: string;
    email: string;
    preferredCourse: string;
    centerId: string;
    assignedCounselorUid?: string;
    assignedCounselor?: string;
    leadStatus: 'Hot' | 'Warm' | 'Cold';
    leadSource?: string;
    leadRationale: string;
    preferredLanguage: string;
    preCallBrief: string;
    doNotPitch: string[];
    nextFollowUp: string;
    applicationDeadline?: string;
  };
}): Promise<StudentProfile> {
  const { actor, input } = params;
  if (actor.role === 'viewer') {
    throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Viewers cannot create leads.');
  }
  assertActorCanAccessCenter(actor, input.centerId, 'create lead');

  const db = getDb();
  await ensureDefaultCentersSeeded();
  const centerSnap = await db.doc(`centers/${input.centerId}`).get();
  if (!centerSnap.exists) {
    throw new AdminOperationError(404, 'CENTER_NOT_FOUND', 'Selected center does not exist.');
  }
  const centerData = centerSnap.data() as Record<string, unknown>;
  if (centerData.status === 'inactive') {
    throw new AdminOperationError(
      409,
      'CENTER_INACTIVE',
      'Deactivated centers cannot accept new leads.'
    );
  }

  let assignedUid = actor.uid;
  let assignedName = actor.displayName;
  let assignedToRole: PlatformRole = actor.role;

  if (input.assignedCounselorUid?.trim()) {
    const resolved = await resolveAuthorizedAssignee(db, {
      actor,
      targetUid: input.assignedCounselorUid.trim(),
      centerId: input.centerId,
      mode: 'lead',
    });
    assignedUid = resolved.uid;
    assignedName = resolved.name;
    assignedToRole = resolved.role;
  } else if (actor.role === 'counselor') {
    assignedUid = actor.uid;
    assignedName = actor.displayName;
    assignedToRole = actor.role;
  }

  const nowIso = new Date().toISOString();
  let leadId = input.id?.trim() || '';
  if (!leadId || RESERVED_DEMO_STUDENT_IDS.has(leadId)) {
    leadId = `STU-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  } else {
    const existingLeadSnap = await db.doc(`leads/${leadId}`).get();
    if (existingLeadSnap.exists) {
      const existingData = existingLeadSnap.data() as StudentProfile & { ownerUid?: string };
      // Idempotent retry: return the already-persisted lead if same creator and same student name
      if (
        existingData.ownerUid === actor.uid &&
        String(existingData.name ?? '').trim().toLowerCase() === input.name.trim().toLowerCase()
      ) {
        return { ...(existingData as StudentProfile), id: existingLeadSnap.id };
      }
      leadId = `STU-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    }
  }
  const centerName = String(centerData.name ?? centerIdToDisplayName(input.centerId));
  const record: StudentProfile = {
    id: leadId,
    profileCategory: input.profileCategory,
    name: input.name.trim(),
    parentName: input.parentName.trim() || 'Not provided',
    phone: input.phone.trim(),
    email: input.email.trim(),
    preferredCourse: input.preferredCourse.trim(),
    centerId: input.centerId,
    campus: centerName,
    assignedCounselorUid: assignedUid,
    assignedCounselor: assignedName,
    assignedToRole,
    assignedByUid: actor.uid,
    assignedAt: nowIso,
    ownerUid: actor.uid,
    leadStatus: input.leadStatus,
    ...(input.leadSource?.trim() ? { leadSource: input.leadSource.trim() } : {}),
    leadRationale: input.leadRationale.trim(),
    preferredLanguage: input.preferredLanguage.trim() || 'English',
    studentSentiment: 'Neutral',
    parentSentiment: 'Neutral',
    preCallBrief: input.preCallBrief.trim(),
    doNotPitch: input.doNotPitch,
    nextFollowUp: input.nextFollowUp.trim() || 'Tomorrow, 11:00 AM',
    ...(input.applicationDeadline ? { applicationDeadline: input.applicationDeadline } : {}),
    atRiskFlag: false,
    atRiskReason: '',
  };

  await db.doc(`leads/${leadId}`).set({
    ...record,
    createdByUid: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  leadsAndCallsCache.invalidate();
  emitCacheInvalidate('leads');

  return record;
}

export async function updateCenterLead(params: {
  actor: AuthenticatedUser;
  leadId: string;
  patch: Partial<{
    profileCategory: 'existing' | 'lead';
    name: string;
    parentName: string;
    phone: string;
    email: string;
    preferredCourse: string;
    centerId: string;
    assignedCounselorUid: string;
    assignedCounselor: string;
    leadStatus: 'Hot' | 'Warm' | 'Cold';
    leadSource?: string;
    leadRationale: string;
    preferredLanguage: string;
    preCallBrief: string;
    doNotPitch: string[];
    nextFollowUp: string;
    applicationDeadline: string;
    atRiskFlag: boolean;
    atRiskReason: string;
  }>;
  req?: Request;
}): Promise<StudentProfile> {
  const { actor, leadId, patch } = params;
  if (actor.role === 'viewer') {
    throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Viewers cannot update leads.');
  }

  const prev = await getAuthorizedLeadById(actor, leadId);
  const canEditAny =
    actor.role === 'super_admin' ||
    actor.role === 'admin' ||
    actor.role === 'lead' ||
    hasPermission(actor.role, actor.permissions, 'leads.edit');

  if (!canEditAny && prev.assignedCounselorUid !== actor.uid && prev.ownerUid !== actor.uid) {
    throw new AdminOperationError(
      403,
      'LEAD_EDIT_DENIED',
      'You are only authorized to edit leads assigned to you.'
    );
  }

  const nextCenterId = patch.centerId ?? prev.centerId ?? campusNameToCenterId(prev.campus);
  assertActorCanAccessCenter(actor, nextCenterId, 'update lead center');

  const db = getDb();
  await ensureDefaultCentersSeeded();
  const centerSnap = await db.doc(`centers/${nextCenterId}`).get();
  if (!centerSnap.exists) {
    throw new AdminOperationError(404, 'CENTER_NOT_FOUND', 'Target center does not exist.');
  }
  const centerName = String(centerSnap.data()?.name ?? centerIdToDisplayName(nextCenterId));

  let assignedUid = prev.assignedCounselorUid;
  let assignedName = prev.assignedCounselor;
  let assignedToRole = prev.assignedToRole;
  let assignedByUid = prev.assignedByUid;
  let assignedAt = prev.assignedAt;

  const isReassign =
    Boolean(patch.assignedCounselorUid?.trim()) &&
    patch.assignedCounselorUid?.trim() !== prev.assignedCounselorUid;

  if (patch.assignedCounselorUid?.trim()) {
    if (isReassign) {
      const resolved = await resolveAuthorizedAssignee(db, {
        actor,
        targetUid: patch.assignedCounselorUid.trim(),
        centerId: nextCenterId,
        mode: 'lead',
      });
      assignedUid = resolved.uid;
      assignedName = resolved.name;
      assignedToRole = resolved.role;
      assignedByUid = actor.uid;
      assignedAt = new Date().toISOString();
    }
  }

  const nowIso = new Date().toISOString();
  const updated: StudentProfile = {
    ...prev,
    ...(patch.profileCategory !== undefined ? { profileCategory: patch.profileCategory } : {}),
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.parentName !== undefined ? { parentName: patch.parentName.trim() } : {}),
    ...(patch.phone !== undefined ? { phone: patch.phone.trim() } : {}),
    ...(patch.email !== undefined ? { email: patch.email.trim() } : {}),
    ...(patch.preferredCourse !== undefined ? { preferredCourse: patch.preferredCourse.trim() } : {}),
    centerId: nextCenterId,
    campus: centerName,
    assignedCounselorUid: assignedUid,
    assignedCounselor: assignedName,
    ...(assignedToRole ? { assignedToRole } : {}),
    ...(assignedByUid ? { assignedByUid } : {}),
    ...(assignedAt ? { assignedAt } : {}),
    ...(patch.leadStatus !== undefined ? { leadStatus: patch.leadStatus } : {}),
    ...(patch.leadRationale !== undefined ? { leadRationale: patch.leadRationale.trim() } : {}),
    ...(patch.preferredLanguage !== undefined ? { preferredLanguage: patch.preferredLanguage.trim() } : {}),
    ...(patch.preCallBrief !== undefined ? { preCallBrief: patch.preCallBrief.trim() } : {}),
    ...(patch.doNotPitch !== undefined ? { doNotPitch: patch.doNotPitch } : {}),
    ...(patch.nextFollowUp !== undefined ? { nextFollowUp: patch.nextFollowUp.trim() } : {}),
    ...(patch.applicationDeadline !== undefined
      ? { applicationDeadline: patch.applicationDeadline }
      : {}),
    ...(patch.atRiskFlag !== undefined ? { atRiskFlag: patch.atRiskFlag } : {}),
    ...(patch.atRiskReason !== undefined ? { atRiskReason: patch.atRiskReason.trim() } : {}),
  };

  const persistLead: Record<string, unknown> = { ...updated, updatedAt: nowIso };
  if (!updated.applicationDeadline) {
    delete persistLead.applicationDeadline;
  }

  await db.doc(`leads/${leadId}`).set(persistLead, { merge: true });
  leadsAndCallsCache.invalidate();
  emitCacheInvalidate('leads');

  if (isReassign) {
    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'LEAD_REASSIGNED',
      targetType: 'lead',
      targetId: leadId,
      targetLabel: updated.name,
      status: 'success',
      requestId: params.req?.requestId,
      before: { assignedCounselorUid: prev.assignedCounselorUid ?? null, assignedCounselor: prev.assignedCounselor },
      after: { assignedCounselorUid: assignedUid ?? null, assignedCounselor: assignedName },
    });
  }

  return updated;
}

export async function listAuthorizedCallsForStudent(
  actor: AuthenticatedUser,
  studentId: string
): Promise<{ student: StudentProfile; calls: CallRecord[] }> {
  const lead = await getAuthorizedLeadById(actor, studentId);
  const db = getDb();
  const [sharedSnap, legacySnap] = await Promise.all([
    db.collection('calls').where('studentId', '==', lead.id).limit(50).get(),
    db.collection(`users/${actor.uid}/calls`).where('studentId', '==', lead.id).limit(50).get(),
  ]);

  const byId = new Map<string, CallRecord>();
  for (const d of legacySnap.docs) {
    const c = { ...(d.data() as CallRecord), id: d.id };
    if (c.studentId === lead.id && !isMismatchedLegacySeedCall(c, lead)) {
      byId.set(c.id, c);
    }
  }
  for (const d of sharedSnap.docs) {
    const c = { ...(d.data() as CallRecord), id: d.id };
    if (c.studentId === lead.id && !isMismatchedLegacySeedCall(c, lead)) {
      byId.set(c.id, c);
    }
  }

  const calls = Array.from(byId.values()).sort((a, b) =>
    String(b.date ?? '').localeCompare(String(a.date ?? ''))
  );

  return { student: lead, calls };
}

export async function createAuthorizedCallRecord(params: {
  actor: AuthenticatedUser;
  input: {
    id?: string;
    studentId: string;
    date?: string;
    durationSec: number;
    source: 'Live Co-Pilot' | 'Uploaded Recording';
    transcript: string;
    detectedLanguage: string;
    summaryBullets: string[];
    studentInterests: string[];
    concernsAndObjections: CallRecord['concernsAndObjections'];
    pendingQueries: string[];
    commitments: CommitmentItem[];
    leadTemperature: CallRecord['leadTemperature'];
    leadRationale: string;
    studentSentiment: CallRecord['studentSentiment'];
    parentSentiment: CallRecord['parentSentiment'];
    talkToListenRatio: number;
    empathyScore: number;
    checklistCoveredCount: number;
    checklistTotalCount: number;
    followupRecommendations: CallRecord['followupRecommendations'];
    whatsappDraft: string;
    emailDraft: CallRecord['emailDraft'];
    atRiskFlag: boolean;
    atRiskReason: string;
  };
}): Promise<{ call: CallRecord; student: StudentProfile }> {
  const { actor, input } = params;
  if (actor.role === 'viewer') {
    throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Viewers cannot record calls.');
  }
  const lead = await getAuthorizedLeadById(actor, input.studentId);
  const db = getDb();

  const now = new Date();
  const nowIso = now.toISOString();
  const defaultStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  let callId = input.id?.trim() || '';
  if (!callId || /^CALL-50[1-4]$/.test(callId)) {
    callId = `CALL-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  } else {
    const existingCallSnap = await db.doc(`calls/${callId}`).get();
    if (existingCallSnap.exists) {
      callId = `CALL-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    }
  }

  const centerId = lead.centerId || campusNameToCenterId(lead.campus);
  const callRecord: CallRecord = {
    id: callId,
    studentId: lead.id,
    counselorUid: actor.uid,
    counselorName: actor.displayName || 'Admissions Counselor',
    centerId,
    campus: lead.campus,
    date: input.date?.trim() || defaultStamp,
    durationSec: input.durationSec,
    source: input.source,
    transcript: input.transcript,
    detectedLanguage: input.detectedLanguage,
    summaryBullets: input.summaryBullets,
    studentInterests: input.studentInterests,
    concernsAndObjections: input.concernsAndObjections,
    pendingQueries: input.pendingQueries,
    commitments: input.commitments,
    leadTemperature: input.leadTemperature,
    leadRationale: input.leadRationale,
    studentSentiment: input.studentSentiment,
    parentSentiment: input.parentSentiment,
    talkToListenRatio: input.talkToListenRatio,
    empathyScore: input.empathyScore,
    checklistCoveredCount: input.checklistCoveredCount,
    checklistTotalCount: input.checklistTotalCount,
    followupRecommendations: input.followupRecommendations,
    whatsappDraft: input.whatsappDraft,
    emailDraft: input.emailDraft,
    atRiskFlag: input.atRiskFlag,
    atRiskReason: input.atRiskReason,
  };

  const derivedBrief = input.summaryBullets.slice(0, 2).join(' ').trim();
  const updatedStudent: StudentProfile = {
    ...lead,
    leadStatus: input.leadTemperature,
    leadRationale: input.leadRationale || lead.leadRationale,
    preferredLanguage: input.detectedLanguage || lead.preferredLanguage,
    studentSentiment: input.studentSentiment,
    parentSentiment: input.parentSentiment,
    preCallBrief: derivedBrief || lead.preCallBrief,
    doNotPitch:
      input.followupRecommendations.avoidMentioning.length > 0
        ? input.followupRecommendations.avoidMentioning.slice(0, 25)
        : lead.doNotPitch,
    nextFollowUp: input.followupRecommendations.bestTimeToCall.trim() || lead.nextFollowUp,
    atRiskFlag: input.atRiskFlag,
    atRiskReason: input.atRiskReason,
  };

  const batch = db.batch();
  batch.set(db.doc(`calls/${callId}`), {
    ...callRecord,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  batch.set(
    db.doc(`leads/${lead.id}`),
    {
      ...updatedStudent,
      updatedAt: nowIso,
    },
    { merge: true }
  );
  await batch.commit();

  leadsAndCallsCache.invalidate();
  emitCacheInvalidate('leads');

  return { call: callRecord, student: updatedStudent };
}

export async function updateAuthorizedCallCommitments(params: {
  actor: AuthenticatedUser;
  callId: string;
  commitments: CommitmentItem[];
}): Promise<CallRecord> {
  const { actor, callId, commitments } = params;
  if (actor.role === 'viewer') {
    throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Viewers cannot update call commitments.');
  }
  const db = getDb();
  const ref = db.doc(`calls/${callId}`);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AdminOperationError(404, 'CALL_NOT_FOUND', 'Call record not found.');
  }
  const prev = { ...(snap.data() as CallRecord), id: snap.id };
  await getAuthorizedLeadById(actor, prev.studentId);

  const nowIso = new Date().toISOString();
  await ref.update({ commitments, updatedAt: nowIso });
  leadsAndCallsCache.invalidate();
  emitCacheInvalidate('leads');

  return { ...prev, commitments };
}

export async function listRecordingSessionsForActor(
  actor: AuthenticatedUser
): Promise<RecordingSessionRecord[]> {
  const db = getDb();
  const snap = await db
    .collection('recordingSessions')
    .where('ownerUid', '==', actor.uid)
    .limit(20)
    .get();

  return snap.docs
    .map((d) => {
      const data = d.data() as RecordingSessionRecord & { ownerUid?: string };
      const { ownerUid: _ownerUid, ...rest } = data;
      void _ownerUid;
      return rest;
    })
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
}

export async function upsertRecordingSessionForActor(params: {
  actor: AuthenticatedUser;
  session: RecordingSessionRecord;
}): Promise<RecordingSessionRecord> {
  const { actor, session } = params;
  if (actor.role === 'viewer') {
    throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Viewers cannot persist recording sessions.');
  }
  if (session.studentId.trim()) {
    await getAuthorizedLeadById(actor, session.studentId.trim());
  }

  const db = getDb();
  const docId = `${actor.uid}_${session.sessionId}`;
  const ref = db.doc(`recordingSessions/${docId}`);
  const existing = await ref.get();
  if (existing.exists) {
    const prevOwner = (existing.data() as { ownerUid?: string })?.ownerUid;
    if (prevOwner && prevOwner !== actor.uid) {
      throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Cannot modify another user recording session.');
    }
  }

  const nowIso = new Date().toISOString();
  const stored: RecordingSessionRecord & { ownerUid: string } = {
    ...session,
    ownerUid: actor.uid,
    createdAt: session.createdAt || nowIso,
    updatedAt: nowIso,
  };
  await ref.set(stored, { merge: true });
  const { ownerUid: _ownerUid, ...dto } = stored;
  void _ownerUid;
  return dto;
}

export async function deleteRecordingSessionForActor(
  actor: AuthenticatedUser,
  sessionId: string
): Promise<void> {
  const db = getDb();
  const ref = db.doc(`recordingSessions/${actor.uid}_${sessionId}`);
  const snap = await ref.get();
  if (!snap.exists) return;
  const owner = (snap.data() as { ownerUid?: string })?.ownerUid;
  if (owner && owner !== actor.uid) {
    throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Cannot delete another user recording session.');
  }
  await ref.delete();
}

// =============================================================================
// Bulk CSV Student/Lead Validation & Batched Import
// =============================================================================

function normalizePhoneDigits(phone: string): string {
  return String(phone ?? '').replace(/\D+/g, '');
}

function normalizeLeadTemp(raw?: string): { valid: boolean; value: LeadTemperature } {
  const clean = String(raw ?? '').trim().toLowerCase();
  if (!clean) return { valid: true, value: 'Warm' };
  if (clean === 'hot') return { valid: true, value: 'Hot' };
  if (clean === 'warm') return { valid: true, value: 'Warm' };
  if (clean === 'cold') return { valid: true, value: 'Cold' };
  return { valid: false, value: 'Warm' };
}

export function canActorBulkImportLeads(actor: AuthenticatedUser): boolean {
  if (actor.role === 'super_admin' || actor.role === 'admin' || actor.role === 'lead') {
    return true;
  }
  return (
    hasPermission(actor.role, actor.permissions, 'leads.edit') &&
    hasPermission(actor.role, actor.permissions, 'leads.create')
  );
}

export async function validateBulkLeadImport(params: {
  actor: AuthenticatedUser;
  rows: BulkImportRowInput[];
  defaultCenterId?: string;
}): Promise<{
  validated: BulkImportValidateResponse;
  resolvedRecordsByRowKey: Map<string, StudentProfile>;
}> {
  const { actor, rows, defaultCenterId } = params;
  if (!canActorBulkImportLeads(actor)) {
    throw new AdminOperationError(
      403,
      'BULK_IMPORT_FORBIDDEN',
      'Your role does not have permission to bulk import student leads.'
    );
  }

  await ensureDefaultCentersSeeded();
  const db = getDb();

  const [centersSnap, directoryUsers, existingLeadsSnap] = await withTimeout(
    Promise.all([
      db.collection('centers').limit(100).get(),
      getRawUsersDirectory(db),
      db.collection('leads').limit(1000).get(),
    ]),
    10_000,
    'bulkImport.loadReferences'
  );

  const centers = centersSnap.docs.map((d) => {
    const c = d.data() as Record<string, unknown>;
    return {
      id: d.id,
      code: String(c.code ?? d.id).trim().toUpperCase(),
      name: String(c.name ?? d.id).trim(),
      status: String(c.status ?? 'active'),
    };
  });

  const activeCenters = centers.filter((c) => c.status === 'active');
  const findCenter = (q: string) => {
    const clean = q.trim();
    if (!clean) return null;
    const lower = clean.toLowerCase();
    const upper = clean.toUpperCase();
    return (
      centers.find((c) => c.id === clean || c.code === upper || c.name.toLowerCase() === lower) ??
      null
    );
  };

  const defaultCenter = defaultCenterId ? findCenter(defaultCenterId) : null;
  if (defaultCenterId && (!defaultCenter || defaultCenter.status !== 'active')) {
    throw new AdminOperationError(400, 'INVALID_CENTER', 'Selected default center is inactive or invalid.');
  }
  if (defaultCenter) {
    assertActorCanAccessCenter(actor, defaultCenter.id, 'import leads');
  }

  const existingByPhone = new Map<string, string>();
  const existingByEmail = new Map<string, string>();
  const existingById = new Set<string>();
  for (const d of existingLeadsSnap.docs) {
    const data = d.data() as StudentProfile & { legacyStudentId?: string };
    if (isSeededDemoLeadRecord(d.id, data)) continue;
    existingById.add(d.id);
    const digits = normalizePhoneDigits(data.phone);
    if (digits.length >= 7 && !existingByPhone.has(digits)) {
      existingByPhone.set(digits, d.id);
    }
    const emailLower = String(data.email ?? '').trim().toLowerCase();
    if (emailLower && emailLower.includes('@') && !existingByEmail.has(emailLower)) {
      existingByEmail.set(emailLower, d.id);
    }
  }

  const activeUsers = directoryUsers.filter((u) => u.status === 'active');
  const allUsersByQuery = (q: string) => {
    const clean = q.trim();
    const lower = clean.toLowerCase();
    return directoryUsers.filter(
      (u) =>
        u.uid === clean ||
        u.email.toLowerCase() === lower ||
        u.name.trim().toLowerCase() === lower
    );
  };

  const seenPhonesInBatch = new Set<string>();
  const seenEmailsInBatch = new Set<string>();
  const resolvedRecordsByRowKey = new Map<string, StudentProfile>();
  const validatedRows: BulkImportValidatedRow[] = [];

  for (const row of rows) {
    const errors: string[] = [];
    const name = row.name.trim();
    const phone = row.phone.trim();
    const phoneDigits = normalizePhoneDigits(phone);
    const email = (row.email ?? '').trim();
    const emailLower = email.toLowerCase();
    const course = row.preferredCourse.trim();
    const language = (row.preferredLanguage ?? '').trim() || 'English';
    const leadSource = (row.leadSource ?? '').trim();
    const remarks = (row.remarks ?? '').trim();
    const tempResult = normalizeLeadTemp(row.leadStatus);

    if (!name) errors.push('Student Name is required.');
    if (!phone) {
      errors.push('Phone Number is required.');
    } else if (!/^[+\d\s().-]+$/.test(phone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
      errors.push('Phone Number must contain 7 to 15 digits with valid phone characters.');
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push('Email format is invalid.');
    }
    if (!course) errors.push('Course is required.');
    if (!tempResult.valid) {
      errors.push('Lead Status must be Hot, Warm, or Cold.');
    }

    // Center check
    const rawCenterQuery = row.centerQuery.trim();
    const targetCenter = rawCenterQuery
      ? findCenter(rawCenterQuery)
      : defaultCenter ?? (actor.centerIds.length === 1 ? findCenter(actor.centerIds[0]) : null);

    if (!rawCenterQuery && !targetCenter) {
      errors.push('Center is required.');
    } else if (!targetCenter) {
      errors.push(`Center "${rawCenterQuery}" was not found.`);
    } else if (targetCenter.status !== 'active') {
      errors.push(`Center "${targetCenter.name}" is inactive.`);
    } else if (!canActorAccessCenter(actor, targetCenter.id)) {
      errors.push(`Access denied for center "${targetCenter.name}".`);
    } else if (!activeCenters.some((c) => c.id === targetCenter.id)) {
      errors.push(`Center "${targetCenter.name}" is inactive.`);
    }

    // Team Lead check (when provided)
    let resolvedTeamLeadUid: string | null = null;
    let resolvedTeamLeadName: string | null = null;
    const rawTeamLeadQuery = (row.assignedTeamLeadQuery ?? '').trim();
    if (rawTeamLeadQuery) {
      const matches = allUsersByQuery(rawTeamLeadQuery);
      if (matches.length === 0) {
        errors.push(`Assigned Team Lead "${rawTeamLeadQuery}" was not found.`);
      } else if (matches.length > 1) {
        errors.push(`Multiple users match Team Lead "${rawTeamLeadQuery}"; specify email.`);
      } else {
        const tl = matches[0];
        if (tl.status !== 'active') {
          errors.push(`Team Lead "${tl.name}" is inactive.`);
        } else if (tl.role !== 'lead') {
          errors.push(`"${tl.name}" does not hold the Team Lead role.`);
        } else if (targetCenter && !tl.centerIds.includes(targetCenter.id)) {
          errors.push(`Team Lead "${tl.name}" is not assigned to ${targetCenter.name}.`);
        } else if (actor.role === 'lead' && tl.uid !== actor.uid) {
          errors.push('Team Leads cannot import leads under a different Team Lead.');
        } else {
          resolvedTeamLeadUid = tl.uid;
          resolvedTeamLeadName = tl.name;
        }
      }
    }

    // Counselor check (when provided, or default to actor)
    let assignedUid = actor.uid;
    let assignedName = actor.displayName || 'Admissions Owner';
    let assignedToRole: PlatformRole = actor.role;

    const rawCounselorQuery = (row.assignedCounselorQuery ?? '').trim();
    if (rawCounselorQuery) {
      const matches = allUsersByQuery(rawCounselorQuery);
      if (matches.length === 0) {
        errors.push(`Assigned Counselor "${rawCounselorQuery}" was not found.`);
      } else if (matches.length > 1) {
        errors.push(`Multiple users match Counselor "${rawCounselorQuery}"; specify email.`);
      } else {
        const u = matches[0];
        if (u.status !== 'active') {
          errors.push(`Assigned user "${u.name}" is inactive or disabled.`);
        } else if (u.role !== 'counselor' && u.role !== 'lead' && u.uid !== actor.uid) {
          errors.push(`"${u.name}" (${u.role}) cannot be assigned student leads.`);
        } else if (targetCenter && u.role !== 'super_admin' && !u.centerIds.includes(targetCenter.id)) {
          errors.push(`"${u.name}" is not assigned to ${targetCenter.name} center.`);
        } else if (
          actor.role === 'lead' &&
          u.uid !== actor.uid &&
          (u.role !== 'counselor' || u.teamLeadUid !== actor.uid)
        ) {
          errors.push(`Team Lead cannot assign "${u.name}" because they do not report to your team.`);
        } else if (
          resolvedTeamLeadUid &&
          u.role === 'counselor' &&
          u.teamLeadUid !== resolvedTeamLeadUid
        ) {
          errors.push(
            `Counselor "${u.name}" does not report to Team Lead "${resolvedTeamLeadName ?? resolvedTeamLeadUid}".`
          );
        } else {
          assignedUid = u.uid;
          assignedName = u.name;
          assignedToRole = u.role;
          if (!resolvedTeamLeadUid && u.teamLeadUid) {
            const tlMatch = activeUsers.find((cand) => cand.uid === u.teamLeadUid);
            resolvedTeamLeadUid = u.teamLeadUid;
            resolvedTeamLeadName = tlMatch?.name ?? u.teamLeadName ?? null;
          }
        }
      }
    } else if (resolvedTeamLeadUid && actor.role === 'lead' && actor.uid === resolvedTeamLeadUid) {
      assignedUid = actor.uid;
      assignedName = actor.displayName || 'Team Lead';
      assignedToRole = actor.role;
    }

    // Duplicate detection (by ID, normalized phone, email, and in-CSV duplicates)
    let duplicateReason: string | undefined;
    let existingLeadId: string | undefined;
    const explicitId = (row.studentId ?? '').trim();
    if (explicitId && existingById.has(explicitId)) {
      duplicateReason = `Existing student ID (${explicitId})`;
      existingLeadId = explicitId;
    } else if (phoneDigits.length >= 7 && existingByPhone.has(phoneDigits)) {
      duplicateReason = 'Existing phone number in database';
      existingLeadId = existingByPhone.get(phoneDigits);
    } else if (emailLower && existingByEmail.has(emailLower)) {
      duplicateReason = 'Existing email address in database';
      existingLeadId = existingByEmail.get(emailLower);
    } else if (phoneDigits.length >= 7 && seenPhonesInBatch.has(phoneDigits)) {
      duplicateReason = 'Duplicate phone number within this CSV file';
    } else if (emailLower && seenEmailsInBatch.has(emailLower)) {
      duplicateReason = 'Duplicate email within this CSV file';
    }

    if (phoneDigits.length >= 7) seenPhonesInBatch.add(phoneDigits);
    if (emailLower) seenEmailsInBatch.add(emailLower);

    const status: BulkImportValidatedRow['status'] =
      errors.length > 0 ? 'invalid' : duplicateReason ? 'duplicate' : 'valid';

    validatedRows.push({
      rowNumber: row.rowNumber,
      clientRowKey: row.clientRowKey,
      status,
      name,
      phone,
      email,
      preferredCourse: course,
      centerId: targetCenter?.id,
      centerName: targetCenter?.name,
      assignedCounselorUid: assignedUid,
      assignedCounselorName: assignedName,
      assignedToRole,
      assignedTeamLeadUid: resolvedTeamLeadUid,
      assignedTeamLeadName: resolvedTeamLeadName,
      preferredLanguage: language,
      leadSource,
      leadStatus: tempResult.value,
      remarks,
      errors,
      duplicateReason,
      existingLeadId,
      allowDuplicate: row.allowDuplicate,
    });

    if (errors.length === 0 && targetCenter) {
      const nowIso = new Date().toISOString();
      resolvedRecordsByRowKey.set(row.clientRowKey, {
        id: explicitId && !RESERVED_DEMO_STUDENT_IDS.has(explicitId) ? explicitId : '',
        profileCategory: row.profileCategory === 'existing' ? 'existing' : 'lead',
        name,
        parentName: (row.parentName ?? '').trim() || 'Not specified',
        phone,
        email,
        preferredCourse: course,
        centerId: targetCenter.id,
        campus: targetCenter.name,
        assignedCounselorUid: assignedUid,
        assignedCounselor: assignedName,
        assignedToRole,
        assignedByUid: actor.uid,
        assignedAt: nowIso,
        ownerUid: actor.uid,
        leadStatus: tempResult.value,
        ...(leadSource ? { leadSource } : {}),
        leadRationale: '',
        preferredLanguage: language,
        studentSentiment: 'Neutral',
        parentSentiment: 'Not Present',
        preCallBrief: remarks,
        doNotPitch: [],
        nextFollowUp: 'Tomorrow, 11:00 AM',
        atRiskFlag: false,
        atRiskReason: '',
      });
    }
  }

  let validRows = 0;
  let invalidRows = 0;
  let duplicateRows = 0;
  for (const r of validatedRows) {
    if (r.status === 'valid') validRows += 1;
    else if (r.status === 'invalid') invalidRows += 1;
    else duplicateRows += 1;
  }

  return {
    validated: {
      summary: {
        totalRows: validatedRows.length,
        validRows,
        invalidRows,
        duplicateRows,
        readyToImport: validRows,
      },
      rows: validatedRows,
    },
    resolvedRecordsByRowKey,
  };
}

export async function commitBulkLeadImport(params: {
  actor: AuthenticatedUser;
  importJobId: string;
  rows: BulkImportRowInput[];
  defaultCenterId?: string;
  duplicatePolicy: 'skip' | 'allow_selected';
  req?: Request;
}): Promise<BulkImportCommitResponse> {
  const startedAt = Date.now();
  const { actor, importJobId, rows, defaultCenterId, duplicatePolicy } = params;
  const { validated, resolvedRecordsByRowKey } = await validateBulkLeadImport({
    actor,
    rows,
    defaultCenterId,
  });

  const db = getDb();
  const nowIso = new Date().toISOString();
  const jobTag = crypto
    .createHash('sha1')
    .update(`${actor.uid}:${importJobId}`)
    .digest('hex')
    .slice(0, 8);

  const toWrite: Array<{ row: BulkImportValidatedRow; record: StudentProfile }> = [];
  const skippedDuplicates: BulkImportCommitResponse['skippedDuplicates'] = [];
  const failedRows: BulkImportCommitResponse['failedRows'] = [];

  for (const vr of validated.rows) {
    if (vr.status === 'invalid') {
      failedRows.push({
        rowNumber: vr.rowNumber,
        clientRowKey: vr.clientRowKey,
        name: vr.name || `Row ${vr.rowNumber}`,
        reason: vr.errors.join(' '),
      });
      continue;
    }

    const isInBatchDup = vr.duplicateReason?.includes('within this CSV');
    if (vr.status === 'duplicate') {
      const canAllow =
        duplicatePolicy === 'allow_selected' && vr.allowDuplicate === true && !isInBatchDup;
      if (!canAllow) {
        skippedDuplicates.push({
          rowNumber: vr.rowNumber,
          clientRowKey: vr.clientRowKey,
          name: vr.name,
          reason: vr.duplicateReason ?? 'Duplicate lead skipped',
          existingLeadId: vr.existingLeadId,
        });
        continue;
      }
    }

    const baseRecord = resolvedRecordsByRowKey.get(vr.clientRowKey);
    if (!baseRecord) {
      failedRows.push({
        rowNumber: vr.rowNumber,
        clientRowKey: vr.clientRowKey,
        name: vr.name,
        reason: 'Unable to resolve target student record.',
      });
      continue;
    }

    const rowHash = crypto
      .createHash('sha1')
      .update(`${importJobId}:${vr.clientRowKey}:${vr.rowNumber}`)
      .digest('hex')
      .slice(0, 6);
    const deterministicId = baseRecord.id || `STU-${jobTag}-${vr.rowNumber}-${rowHash}`;
    toWrite.push({
      row: vr,
      record: {
        ...baseRecord,
        id: deterministicId,
        importJobId,
      },
    });
  }

  const importedLeads: StudentProfile[] = [];
  const CHUNK_SIZE = 200;

  for (let offset = 0; offset < toWrite.length; offset += CHUNK_SIZE) {
    const chunk = toWrite.slice(offset, offset + CHUNK_SIZE);
    const docRefs = chunk.map((item) => db.doc(`leads/${item.record.id}`));
    const existingSnaps = docRefs.length > 0 ? await withTimeout(db.getAll(...docRefs), 8000, 'bulkImport.checkExisting') : [];
    const existingDocMap = new Map(existingSnaps.map((s) => [s.id, s]));

    const batch = db.batch();
    const pendingItems: Array<{ row: BulkImportValidatedRow; record: StudentProfile }> = [];

    for (const item of chunk) {
      const snap = existingDocMap.get(item.record.id);
      if (snap?.exists) {
        const snapData = snap.data() as StudentProfile;
        if (snapData.importJobId === importJobId) {
          // Idempotent retry: already imported in this same job
          importedLeads.push({ ...snapData, id: snap.id });
        } else {
          skippedDuplicates.push({
            rowNumber: item.row.rowNumber,
            clientRowKey: item.row.clientRowKey,
            name: item.row.name,
            reason: `Existing student ID (${item.record.id}) already exists.`,
            existingLeadId: snap.id,
          });
        }
        continue;
      }

      batch.set(db.doc(`leads/${item.record.id}`), {
        ...item.record,
        createdByUid: actor.uid,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      pendingItems.push(item);
    }

    if (pendingItems.length > 0) {
      try {
        await withTimeout(batch.commit(), 10_000, `bulkImport.commit_${offset}`);
        for (const item of pendingItems) {
          importedLeads.push(item.record);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Batch write failed.';
        for (const item of pendingItems) {
          failedRows.push({
            rowNumber: item.row.rowNumber,
            clientRowKey: item.row.clientRowKey,
            name: item.row.name,
            reason: msg,
          });
        }
        if (isTransientFirestoreError(err)) {
          // Stop further batches on quota/transient exhaustion instead of spamming retries
          for (const rem of toWrite.slice(offset + CHUNK_SIZE)) {
            failedRows.push({
              rowNumber: rem.row.rowNumber,
              clientRowKey: rem.row.clientRowKey,
              name: rem.row.name,
              reason: 'Skipped after database rate limit or transient failure; retry failed rows.',
            });
          }
          break;
        }
      }
    }
  }

  if (importedLeads.length > 0) {
    leadsAndCallsCache.invalidate();
    emitCacheInvalidate('leads');
    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'LEADS_BULK_IMPORTED',
      targetType: 'lead',
      targetId: importJobId,
      targetLabel: `Bulk CSV import (${importedLeads.length} imported${failedRows.length > 0 ? `, ${failedRows.length} failed` : ''})`,
      status: 'success',
      requestId: params.req?.requestId,
      after: {
        importJobId,
        importedCount: importedLeads.length,
        skippedDuplicatesCount: skippedDuplicates.length,
        failedCount: failedRows.length,
      },
    }).catch(() => {});
  }

  return {
    importJobId,
    durationMs: Date.now() - startedAt,
    summary: {
      totalRows: rows.length,
      importedCount: importedLeads.length,
      skippedDuplicatesCount: skippedDuplicates.length,
      failedCount: failedRows.length,
    },
    importedLeads,
    skippedDuplicates,
    failedRows,
  };
}

export async function listCenterDirectoryUsers(
  actor: AuthenticatedUser,
  centerId?: string
): Promise<
  Array<{
    uid: string;
    name: string;
    email: string;
    role: PlatformRole;
    centerIds: string[];
    designation: string;
    teamLeadUid: string | null;
    teamLeadName: string | null;
    status: 'active';
  }>
> {
  const db = getDb();
  const directoryUsers = await getRawUsersDirectory(db);
  const rows = directoryUsers.filter((u) => u.status === 'active');

  return rows
    .filter((u) => {
      if (centerId && centerId !== 'all') {
        assertActorCanAccessCenter(actor, centerId, 'view center staff');
        return u.role === 'super_admin' || u.centerIds.includes(centerId);
      }
      if (actor.role === 'super_admin') return true;
      return u.role === 'super_admin' || u.centerIds.some((cid) => actor.centerIds.includes(cid));
    })
    .map(({ uid, name, email, role, centerIds, designation, teamLeadUid, teamLeadName }) => ({
      uid,
      name,
      email,
      role,
      centerIds,
      designation,
      teamLeadUid,
      teamLeadName,
      status: 'active' as const,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function emitTaskNotification(params: {
  db: Firestore;
  recipientUid: string;
  centerId: string;
  task: TaskRecord;
  type: 'task_assigned' | 'task_reassigned' | 'task_completed';
  title: string;
  description: string;
}): Promise<void> {
  const notifId = `task_${params.type}_${params.task.id}_${Date.now()}`;
  const nowIso = new Date().toISOString();
  const dueLabel = params.task.dueTime
    ? `${params.task.dueDate} at ${params.task.dueTime}`
    : params.task.dueDate;

  const payload = {
    notificationId: notifId,
    userId: params.recipientUid,
    centerId: params.centerId,
    studentId: params.task.studentId,
    studentName: params.task.studentName,
    relatedTaskId: params.task.id,
    type: params.type,
    title: params.title,
    description: params.description,
    dueAt: `${params.task.dueDate}T${params.task.dueTime || '18:00'}:00.000Z`,
    dueLabel,
    bucket: params.task.dueDate <= normalizeIstTodayIso() ? 'today' : 'upcoming',
    createdAt: nowIso,
    readAt: null,
    status: 'unread',
    priority: params.task.priority === 'urgent' ? 'urgent' : params.task.priority === 'high' ? 'high' : 'medium',
    actionLabel: 'View Task',
  };

  await params.db.doc(`users/${params.recipientUid}/notifications/${notifId}`).set(payload);
}

export async function listAuthorizedTasks(
  actor: AuthenticatedUser,
  filters: {
    centerId?: string;
    assignedToUid?: string;
    priority?: TaskPriority;
    status?: TaskStatus;
    dueDate?: string;
  } = {}
): Promise<TaskRecord[]> {
  if (filters.centerId && filters.centerId !== 'all') {
    assertActorCanAccessCenter(actor, filters.centerId, 'list tasks');
  }

  const cacheKey = `${actor.uid}::${actor.role}::${actor.centerIds.slice().sort().join(',')}::${JSON.stringify(filters)}`;
  return tasksListCache.getOrLoad(cacheKey, async () => {
    const db = getDb();
    let q: FirebaseFirestore.Query = db.collection('tasks');

    if (actor.role !== 'super_admin') {
      if (actor.centerIds.length === 0) return [];
      const scoped =
        filters.centerId && filters.centerId !== 'all'
          ? [filters.centerId]
          : actor.centerIds.slice(0, 30);
      q = q.where('centerId', 'in', scoped);
    } else if (filters.centerId && filters.centerId !== 'all') {
      q = q.where('centerId', '==', filters.centerId);
    }

    const snap = await q.limit(250).get();
    let tasks: TaskRecord[] = snap.docs.map((doc) => {
      const raw = doc.data() as TaskRecord;
      const base: TaskRecord = { ...raw, id: doc.id };
      return { ...base, status: computeEffectiveTaskStatus(base) };
    });

    if (actor.role === 'counselor' && !hasPermission(actor.role, actor.permissions, 'tasks.view_center')) {
      tasks = tasks.filter(
        (t) => t.assignedToUid === actor.uid || t.createdByUid === actor.uid
      );
    } else if (actor.role === 'lead') {
      const directoryUsers = await getRawUsersDirectory(db);
      const myCounselorUids = new Set(
        directoryUsers
          .filter((u) => u.status === 'active' && u.role === 'counselor' && u.teamLeadUid === actor.uid)
          .map((u) => u.uid)
      );
      tasks = tasks.filter(
        (t) =>
          t.assignedToUid === actor.uid ||
          t.createdByUid === actor.uid ||
          t.teamLeadUid === actor.uid ||
          myCounselorUids.has(t.assignedToUid)
      );
    }

    if (filters.assignedToUid) {
      tasks = tasks.filter((t) => t.assignedToUid === filters.assignedToUid);
    }
    if (filters.priority) {
      tasks = tasks.filter((t) => t.priority === filters.priority);
    }
    if (filters.status) {
      tasks = tasks.filter((t) => t.status === filters.status);
    }
    if (filters.dueDate) {
      tasks = tasks.filter((t) => t.dueDate === filters.dueDate);
    }

    const priorityRank: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
    return tasks.sort((a, b) => {
      if (a.status === 'overdue' && b.status !== 'overdue') return -1;
      if (b.status === 'overdue' && a.status !== 'overdue') return 1;
      if (priorityRank[a.priority] !== priorityRank[b.priority]) {
        return priorityRank[a.priority] - priorityRank[b.priority];
      }
      return a.dueDate.localeCompare(b.dueDate);
    });
  });
}

export async function createTaskRecord(params: {
  actor: AuthenticatedUser;
  input: {
    title: string;
    description: string;
    studentId: string;
    centerId?: string;
    assignedToUid: string;
    priority: TaskPriority;
    dueDate: string;
    dueTime?: string;
  };
  req?: Request;
}): Promise<TaskRecord> {
  const { actor, input } = params;
  if (actor.role === 'viewer') {
    throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Viewers cannot create tasks.');
  }

  const canAssignToOthers =
    actor.role === 'super_admin' ||
    hasPermission(actor.role, actor.permissions, 'tasks.assign');

  if (!canAssignToOthers && input.assignedToUid !== actor.uid) {
    throw new AdminOperationError(
      403,
      'PERMISSION_DENIED',
      'Only Admins, Team Leads, or Super Admins can assign tasks to other counselors.'
    );
  }

  const db = getDb();
  const lead = await getAuthorizedLeadById(actor, input.studentId);
  const centerId = input.centerId || lead.centerId || campusNameToCenterId(lead.campus);
  assertActorCanAccessCenter(actor, centerId, 'assign task');

  const centerSnap = await db.doc(`centers/${centerId}`).get();
  const centerName = centerSnap.exists
    ? String(centerSnap.data()?.name ?? centerIdToDisplayName(centerId))
    : centerIdToDisplayName(centerId);

  const resolvedAssignee = await resolveAuthorizedAssignee(db, {
    actor,
    targetUid: input.assignedToUid,
    centerId,
    mode: 'task',
  });

  const now = new Date().toISOString();
  const taskId = `TASK-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const task: TaskRecord = {
    id: taskId,
    title: input.title.trim(),
    description: input.description.trim(),
    studentId: lead.id,
    studentName: lead.name,
    centerId,
    centerName,
    assignedToUid: resolvedAssignee.uid,
    assignedToName: resolvedAssignee.name,
    teamLeadUid:
      resolvedAssignee.teamLeadUid ?? (actor.role === 'lead' ? actor.uid : null),
    createdByUid: actor.uid,
    createdByName: actor.displayName,
    priority: input.priority,
    dueDate: input.dueDate.trim(),
    ...(input.dueTime?.trim() ? { dueTime: input.dueTime.trim() } : {}),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  task.status = computeEffectiveTaskStatus(task);

  await db.doc(`tasks/${taskId}`).set(task);
  tasksListCache.invalidate();
  emitCacheInvalidate('tasks');

  await emitTaskNotification({
    db,
    recipientUid: task.assignedToUid,
    centerId,
    task,
    type: 'task_assigned',
    title: `NEW TASK ASSIGNED — ${task.title}`,
    description: `${actor.displayName} assigned "${task.title}" for ${task.studentName} (${centerName}).`,
  });

  await writeAuditLog({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'TASK_ASSIGNED',
    targetType: 'task',
    targetId: taskId,
    targetLabel: `${task.title} -> ${task.assignedToName}`,
    status: 'success',
    requestId: params.req?.requestId,
    after: { centerId, studentId: task.studentId, assignedToUid: task.assignedToUid, priority: task.priority },
  });

  return task;
}

export async function updateTaskRecord(params: {
  actor: AuthenticatedUser;
  taskId: string;
  patch: Partial<{
    title: string;
    description: string;
    centerId: string;
    assignedToUid: string;
    priority: TaskPriority;
    dueDate: string;
    dueTime: string;
    status: TaskStatus;
  }>;
  req?: Request;
}): Promise<TaskRecord> {
  const { actor, taskId, patch } = params;
  if (actor.role === 'viewer') {
    throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Viewers cannot modify tasks.');
  }

  const db = getDb();
  const ref = db.doc(`tasks/${taskId}`);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AdminOperationError(404, 'TASK_NOT_FOUND', 'Task not found.');
  }
  const prev = { ...(snap.data() as TaskRecord), id: snap.id };
  assertActorCanAccessCenter(actor, prev.centerId, 'update task');

  const canAssign =
    actor.role === 'super_admin' ||
    hasPermission(actor.role, actor.permissions, 'tasks.assign');

  if (actor.role === 'counselor' && !canAssign) {
    if (prev.assignedToUid !== actor.uid && prev.createdByUid !== actor.uid) {
      throw new AdminOperationError(403, 'TASK_ACCESS_DENIED', 'You can only update your own assigned tasks.');
    }
    if (patch.assignedToUid && patch.assignedToUid !== prev.assignedToUid) {
      throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Counselors cannot reassign tasks.');
    }
  } else if (actor.role === 'lead') {
    const directoryUsers = await getRawUsersDirectory(db);
    const myCounselorUids = new Set(
      directoryUsers
        .filter((u) => u.status === 'active' && u.role === 'counselor' && u.teamLeadUid === actor.uid)
        .map((u) => u.uid)
    );
    const inMyTeam =
      prev.assignedToUid === actor.uid ||
      prev.createdByUid === actor.uid ||
      prev.teamLeadUid === actor.uid ||
      myCounselorUids.has(prev.assignedToUid);
    if (!inMyTeam) {
      throw new AdminOperationError(
        403,
        'TEAM_SCOPE_DENIED',
        'Team Leads can only manage tasks within their own team.'
      );
    }
  }

  const nextCenterId = patch.centerId ?? prev.centerId;
  if (nextCenterId !== prev.centerId) {
    assertActorCanAccessCenter(actor, nextCenterId, 'move task center');
  }

  let nextAssignedUid = prev.assignedToUid;
  let nextAssignedName = prev.assignedToName;
  let nextTeamLeadUid = prev.teamLeadUid ?? null;
  const isReassign = Boolean(patch.assignedToUid && patch.assignedToUid !== prev.assignedToUid);
  if (isReassign && patch.assignedToUid) {
    const resolved = await resolveAuthorizedAssignee(db, {
      actor,
      targetUid: patch.assignedToUid,
      centerId: nextCenterId,
      mode: 'task',
    });
    nextAssignedUid = resolved.uid;
    nextAssignedName = resolved.name;
    nextTeamLeadUid = resolved.teamLeadUid ?? (actor.role === 'lead' ? actor.uid : null);
  }

  const now = new Date().toISOString();
  const nextTask: TaskRecord = {
    ...prev,
    title: patch.title !== undefined ? patch.title.trim() : prev.title,
    description: patch.description !== undefined ? patch.description.trim() : prev.description,
    centerId: nextCenterId,
    centerName:
      nextCenterId === prev.centerId ? prev.centerName : centerIdToDisplayName(nextCenterId),
    assignedToUid: nextAssignedUid,
    assignedToName: nextAssignedName,
    teamLeadUid: nextTeamLeadUid,
    priority: patch.priority ?? prev.priority,
    dueDate: patch.dueDate ?? prev.dueDate,
    dueTime: patch.dueTime === '' ? undefined : (patch.dueTime ?? prev.dueTime),
    status: patch.status ?? prev.status,
    updatedAt: now,
  };
  nextTask.status = computeEffectiveTaskStatus(nextTask);

  const persistDoc: Record<string, unknown> = { ...nextTask };
  if (nextTask.dueTime === undefined) {
    delete persistDoc.dueTime;
  }
  await ref.set(persistDoc);
  tasksListCache.invalidate();
  emitCacheInvalidate('tasks');

  if (isReassign) {
    await emitTaskNotification({
      db,
      recipientUid: nextTask.assignedToUid,
      centerId: nextTask.centerId,
      task: nextTask,
      type: 'task_reassigned',
      title: `TASK REASSIGNED — ${nextTask.title}`,
      description: `${actor.displayName} reassigned "${nextTask.title}" for ${nextTask.studentName} to you.`,
    });
    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'TASK_REASSIGNED',
      targetType: 'task',
      targetId: taskId,
      targetLabel: nextTask.title,
      status: 'success',
      requestId: params.req?.requestId,
      before: { assignedToUid: prev.assignedToUid },
      after: { assignedToUid: nextTask.assignedToUid },
    });
  } else if (prev.status !== 'completed' && nextTask.status === 'completed') {
    if (nextTask.createdByUid && nextTask.createdByUid !== actor.uid) {
      await emitTaskNotification({
        db,
        recipientUid: nextTask.createdByUid,
        centerId: nextTask.centerId,
        task: nextTask,
        type: 'task_completed',
        title: `TASK COMPLETED — ${nextTask.title}`,
        description: `${actor.displayName} completed "${nextTask.title}" for ${nextTask.studentName}.`,
      });
    }
  }

  return nextTask;
}

export async function deleteTaskRecord(params: {
  actor: AuthenticatedUser;
  taskId: string;
  req?: Request;
}): Promise<void> {
  const { actor, taskId } = params;
  const db = getDb();
  const ref = db.doc(`tasks/${taskId}`);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AdminOperationError(404, 'TASK_NOT_FOUND', 'Task not found.');
  }
  const prev = snap.data() as TaskRecord;
  assertActorCanAccessCenter(actor, prev.centerId, 'delete task');

  let canDelete =
    actor.role === 'super_admin' ||
    actor.role === 'admin' ||
    prev.createdByUid === actor.uid;

  if (!canDelete && actor.role === 'lead' && hasPermission(actor.role, actor.permissions, 'tasks.assign')) {
    const directoryUsers = await getRawUsersDirectory(db);
    const myCounselorUids = new Set(
      directoryUsers
        .filter((u) => u.status === 'active' && u.role === 'counselor' && u.teamLeadUid === actor.uid)
        .map((u) => u.uid)
    );
    canDelete =
      prev.assignedToUid === actor.uid ||
      prev.teamLeadUid === actor.uid ||
      myCounselorUids.has(prev.assignedToUid);
  }

  if (!canDelete) {
    throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Not authorized to delete this task.');
  }

  await ref.delete();
  tasksListCache.invalidate();
  emitCacheInvalidate('tasks');
  await writeAuditLog({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'TASK_DELETED',
    targetType: 'task',
    targetId: taskId,
    targetLabel: prev.title,
    status: 'success',
    requestId: params.req?.requestId,
  });
}
