import crypto from 'crypto';
import type { Request } from 'express';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminApp, hasAdminServiceAccountCredentials, type AuthenticatedUser } from './auth.js';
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
  CallRecord,
  CenterRecord,
  StudentProfile,
  TaskPriority,
  TaskRecord,
  TaskStatus,
} from '../src/types.js';

function getDb(): Firestore {
  if (!hasAdminServiceAccountCredentials()) {
    throw new AdminOperationError(
      503,
      'ADMIN_CREDENTIALS_MISSING',
      'Firebase Admin credentials are required for multi-center workspace operations.'
    );
  }
  return getFirestore(getFirebaseAdminApp());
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
  if (!hasAdminServiceAccountCredentials()) return;
  const db = getDb();
  const snap = await db.collection('centers').limit(1).get();
  if (!snap.empty) return;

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
  await batch.commit();
}

export async function listAuthorizedCenters(actor: AuthenticatedUser): Promise<CenterRecord[]> {
  await ensureDefaultCentersSeeded();
  const db = getDb();

  const [centersSnap, usersSnap] = await Promise.all([
    db.collection('centers').get(),
    db.collection('users').get(),
  ]);

  const userCountMap = new Map<string, number>();
  for (const u of usersSnap.docs) {
    const d = u.data();
    if (d.status === 'deleted') continue;
    const cIds = Array.isArray(d.centerIds) ? d.centerIds : [];
    for (const cid of cIds) {
      if (typeof cid === 'string' && cid.trim()) {
        userCountMap.set(cid, (userCountMap.get(cid) ?? 0) + 1);
      }
    }
  }

  const allCenters: CenterRecord[] = centersSnap.docs.map((doc) => {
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
  if (!hasAdminServiceAccountCredentials()) return;
  await ensureDefaultCentersSeeded();
  const db = getDb();

  const [legacyStudents, legacyCalls] = await Promise.all([
    db.collection(`users/${actor.uid}/students`).limit(300).get(),
    db.collection(`users/${actor.uid}/calls`).limit(300).get(),
  ]);

  if (legacyStudents.empty && legacyCalls.empty) return;

  const batch = db.batch();
  let writes = 0;

  for (const docSnap of legacyStudents.docs) {
    const s = docSnap.data() as StudentProfile;
    const centerId = s.centerId || campusNameToCenterId(s.campus);
    const sharedId = `${actor.uid.slice(0, 6)}_${docSnap.id}`;
    const existing = await db.doc(`leads/${sharedId}`).get();
    if (!existing.exists) {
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
    const centerId = c.centerId || campusNameToCenterId(c.campus);
    const sharedCallId = `${actor.uid.slice(0, 6)}_${docSnap.id}`;
    const sharedStudentId = `${actor.uid.slice(0, 6)}_${c.studentId}`;
    const existing = await db.doc(`calls/${sharedCallId}`).get();
    if (!existing.exists) {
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
    await batch.commit();
  }
}

export async function listAuthorizedLeadsAndCalls(
  actor: AuthenticatedUser,
  filterCenterId?: string
): Promise<{ leads: StudentProfile[]; calls: CallRecord[] }> {
  await ensureDefaultCentersSeeded();
  if (filterCenterId && filterCenterId !== 'all') {
    assertActorCanAccessCenter(actor, filterCenterId, 'filter leads');
  }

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
    leadQuery.limit(500).get(),
    callQuery.limit(500).get(),
  ]);

  let leads = leadSnap.docs.map((d) => ({ ...(d.data() as StudentProfile), id: d.id }));
  let calls = callSnap.docs.map((d) => ({ ...(d.data() as CallRecord), id: d.id }));

  // Counselors only access leads assigned to or created/owned by them within their assigned centers
  if (actor.role === 'counselor' && !hasPermission(actor.role, actor.permissions, 'leads.view_center')) {
    leads = leads.filter(
      (l) => l.assignedCounselorUid === actor.uid || l.ownerUid === actor.uid
    );
    const allowedIds = new Set(leads.map((l) => l.id));
    calls = calls.filter(
      (c) => c.counselorUid === actor.uid || allowedIds.has(c.studentId)
    );
  }

  calls.sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  return { leads, calls };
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
  if (
    input.assignedCounselorUid &&
    input.assignedCounselorUid !== actor.uid &&
    (actor.role === 'super_admin' || actor.role === 'admin' || actor.role === 'lead')
  ) {
    const userSnap = await db.doc(`users/${input.assignedCounselorUid}`).get();
    if (!userSnap.exists) {
      throw new AdminOperationError(404, 'COUNSELOR_NOT_FOUND', 'Assigned counselor not found.');
    }
    const uData = userSnap.data() as Record<string, unknown>;
    const uCenters = Array.isArray(uData.centerIds) ? uData.centerIds : [];
    if (normalizeRole(uData.role) !== 'super_admin' && !uCenters.includes(input.centerId)) {
      throw new AdminOperationError(
        403,
        'COUNSELOR_CENTER_MISMATCH',
        'Assigned counselor is not a member of the selected center.'
      );
    }
    assignedUid = userSnap.id;
    assignedName = String(uData.displayName ?? input.assignedCounselor ?? actor.displayName);
  }

  const leadId = input.id?.trim() || `STU-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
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
    ownerUid: actor.uid,
    leadStatus: input.leadStatus,
    leadRationale: input.leadRationale.trim(),
    preferredLanguage: input.preferredLanguage.trim() || 'English',
    studentSentiment: 'Neutral',
    parentSentiment: 'Neutral',
    preCallBrief: input.preCallBrief.trim() || `New ${centerName} enquiry for ${input.preferredCourse}.`,
    doNotPitch: input.doNotPitch,
    nextFollowUp: input.nextFollowUp.trim() || 'Tomorrow, 11:00 AM',
    ...(input.applicationDeadline ? { applicationDeadline: input.applicationDeadline } : {}),
    atRiskFlag: false,
    atRiskReason: '',
  };

  await db.doc(`leads/${leadId}`).set({
    ...record,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  return record;
}

export async function listCenterDirectoryUsers(
  actor: AuthenticatedUser,
  centerId?: string
): Promise<Array<{ uid: string; name: string; email: string; role: PlatformRole; centerIds: string[] }>> {
  const db = getDb();
  const snap = await db.collection('users').get();
  const rows = snap.docs
    .map((doc) => {
      const d = doc.data() as Record<string, unknown>;
      const role = normalizeRole(d.role);
      const centerIds = Array.isArray(d.centerIds) ? d.centerIds.map(String) : [];
      return {
        uid: doc.id,
        name: String(d.displayName ?? d.email ?? doc.id),
        email: String(d.email ?? ''),
        role,
        centerIds,
        status: String(d.status ?? 'active'),
      };
    })
    .filter((u) => u.status === 'active');

  return rows
    .filter((u) => {
      if (centerId && centerId !== 'all') {
        assertActorCanAccessCenter(actor, centerId, 'view center staff');
        return u.role === 'super_admin' || u.centerIds.includes(centerId);
      }
      if (actor.role === 'super_admin') return true;
      return u.role === 'super_admin' || u.centerIds.some((cid) => actor.centerIds.includes(cid));
    })
    .map(({ uid, name, email, role, centerIds }) => ({ uid, name, email, role, centerIds }))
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

  const snap = await q.limit(500).get();
  let tasks: TaskRecord[] = snap.docs.map((doc) => {
    const raw = doc.data() as TaskRecord;
    const base: TaskRecord = { ...raw, id: doc.id };
    return { ...base, status: computeEffectiveTaskStatus(base) };
  });

  if (actor.role === 'counselor' && !hasPermission(actor.role, actor.permissions, 'tasks.view_center')) {
    tasks = tasks.filter(
      (t) => t.assignedToUid === actor.uid || t.createdByUid === actor.uid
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

  const assigneeSnap = await db.doc(`users/${input.assignedToUid}`).get();
  if (!assigneeSnap.exists) {
    throw new AdminOperationError(404, 'ASSIGNEE_NOT_FOUND', 'Assigned counselor account not found.');
  }
  const assigneeData = assigneeSnap.data() as Record<string, unknown>;
  if (assigneeData.status === 'disabled' || assigneeData.status === 'deleted') {
    throw new AdminOperationError(400, 'ASSIGNEE_INACTIVE', 'Cannot assign tasks to a disabled user.');
  }
  const assigneeCenters = Array.isArray(assigneeData.centerIds) ? assigneeData.centerIds : [];
  if (normalizeRole(assigneeData.role) !== 'super_admin' && !assigneeCenters.includes(centerId)) {
    throw new AdminOperationError(
      403,
      'ASSIGNEE_CENTER_MISMATCH',
      'Selected counselor is not assigned to this center.'
    );
  }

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
    assignedToUid: assigneeSnap.id,
    assignedToName: String(assigneeData.displayName ?? assigneeData.email ?? assigneeSnap.id),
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
  }

  const nextCenterId = patch.centerId ?? prev.centerId;
  if (nextCenterId !== prev.centerId) {
    assertActorCanAccessCenter(actor, nextCenterId, 'move task center');
  }

  let nextAssignedUid = prev.assignedToUid;
  let nextAssignedName = prev.assignedToName;
  const isReassign = Boolean(patch.assignedToUid && patch.assignedToUid !== prev.assignedToUid);
  if (isReassign && patch.assignedToUid) {
    const assigneeSnap = await db.doc(`users/${patch.assignedToUid}`).get();
    if (!assigneeSnap.exists) {
      throw new AdminOperationError(404, 'ASSIGNEE_NOT_FOUND', 'Target counselor not found.');
    }
    const uData = assigneeSnap.data() as Record<string, unknown>;
    const uCenters = Array.isArray(uData.centerIds) ? uData.centerIds : [];
    if (normalizeRole(uData.role) !== 'super_admin' && !uCenters.includes(nextCenterId)) {
      throw new AdminOperationError(
        403,
        'ASSIGNEE_CENTER_MISMATCH',
        'Target counselor is not assigned to this center.'
      );
    }
    nextAssignedUid = assigneeSnap.id;
    nextAssignedName = String(uData.displayName ?? uData.email ?? assigneeSnap.id);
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

  const canDelete =
    actor.role === 'super_admin' ||
    hasPermission(actor.role, actor.permissions, 'tasks.assign') ||
    prev.createdByUid === actor.uid;

  if (!canDelete) {
    throw new AdminOperationError(403, 'PERMISSION_DENIED', 'Not authorized to delete this task.');
  }

  await ref.delete();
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
