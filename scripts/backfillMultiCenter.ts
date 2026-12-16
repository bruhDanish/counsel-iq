import 'dotenv/config';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getFirebaseAdminApp, hasAdminServiceAccountCredentials } from '../server/auth.js';
import {
  ALL_PERMISSIONS,
  DEFAULT_CENTER_IDS,
  INITIAL_SUPER_ADMIN_EMAIL,
  ROLE_DEFAULT_PERMISSIONS,
  campusNameToCenterId,
  centerIdToDisplayName,
  normalizeRole,
} from '../server/permissions.js';
import { ensureDefaultCentersSeeded } from '../server/workspaceStore.js';
import type { CallRecord, StudentProfile } from '../src/types.js';

/**
 * Idempotent, non-destructive backfill script for existing CounselIQ Firebase users and workspace records:
 * 1. Ensures the 4 baseline centers (`ctr_bengaluru`, `ctr_lucknow`, `ctr_noida`, `ctr_pune`) exist.
 * 2. Preserves all existing Auth UIDs, roles, emails, and custom claims, safely adding missing `centerIds`
 *    and `mustChangePassword: false` without ever forcing password resets on existing accounts.
 * 3. Copies legacy `users/{uid}/students` & `users/{uid}/calls` into top-level `leads` & `calls`
 *    (non-destructive; keeps original `users/{uid}/*` subcollections intact).
 */
async function main() {
  if (!hasAdminServiceAccountCredentials()) {
    throw new Error('Missing Firebase Admin credentials.');
  }
  const app = getFirebaseAdminApp();
  const auth = getAuth(app);
  const db = getFirestore(app);

  await ensureDefaultCentersSeeded();

  const authUsers = await auth.listUsers(1000);
  const nowIso = new Date().toISOString();

  for (const u of authUsers.users) {
    const email = (u.email ?? '').toLowerCase();
    const userRef = db.doc(`users/${u.uid}`);
    const snap = await userRef.get();
    const dbData = snap.exists ? (snap.data() as Record<string, unknown>) : {};
    const claimRole = typeof u.customClaims?.role === 'string' ? normalizeRole(u.customClaims.role) : null;
    const dbRole = typeof dbData.role === 'string' ? normalizeRole(dbData.role) : null;

    const effectiveRole =
      email === INITIAL_SUPER_ADMIN_EMAIL
        ? 'super_admin'
        : dbRole ?? claimRole ?? 'counselor';

    const existingCenters = Array.isArray(dbData.centerIds)
      ? dbData.centerIds.map(String).filter(Boolean)
      : [];
    const effectiveCenters =
      existingCenters.length > 0 ? existingCenters : [...DEFAULT_CENTER_IDS];

    const effectivePerms =
      effectiveRole === 'super_admin'
        ? [...ALL_PERMISSIONS]
        : Array.isArray(dbData.permissions) && dbData.permissions.length > 0
          ? dbData.permissions
          : [...ROLE_DEFAULT_PERMISSIONS[effectiveRole]];

    await userRef.set(
      {
        uid: u.uid,
        email,
        displayName: String(dbData.displayName || u.displayName || email.split('@')[0] || 'Counselor'),
        role: effectiveRole,
        permissions: effectivePerms,
        centerIds: effectiveCenters,
        primaryCenterId:
          typeof dbData.primaryCenterId === 'string' && effectiveCenters.includes(dbData.primaryCenterId)
            ? dbData.primaryCenterId
            : effectiveCenters[0],
        mustChangePassword: dbData.mustChangePassword === true ? true : false,
        status: dbData.status === 'disabled' ? 'disabled' : 'active',
        updatedAt: nowIso,
      },
      { merge: true }
    );

    await auth.setCustomUserClaims(u.uid, {
      ...(u.customClaims ?? {}),
      role: effectiveRole,
      centerIds: effectiveCenters,
      mustChangePassword: dbData.mustChangePassword === true ? true : false,
      disabled: u.disabled,
    });

    // Copy legacy user-scoped students & calls non-destructively into shared top-level collections
    const [stuSnap, callSnap] = await Promise.all([
      db.collection(`users/${u.uid}/students`).get(),
      db.collection(`users/${u.uid}/calls`).get(),
    ]);

    const batch = db.batch();
    let count = 0;
    for (const d of stuSnap.docs) {
      const s = d.data() as StudentProfile;
      const cid = s.centerId || campusNameToCenterId(s.campus);
      const sharedId = `${u.uid.slice(0, 6)}_${d.id}`;
      const existingLead = await db.doc(`leads/${sharedId}`).get();
      if (!existingLead.exists) {
        batch.set(db.doc(`leads/${sharedId}`), {
          ...s,
          id: sharedId,
          legacyStudentId: d.id,
          centerId: cid,
          campus: centerIdToDisplayName(cid),
          assignedCounselorUid: s.assignedCounselorUid || u.uid,
          ownerUid: u.uid,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        count += 1;
      }
    }

    for (const d of callSnap.docs) {
      const c = d.data() as CallRecord;
      const cid = c.centerId || campusNameToCenterId(c.campus);
      const sharedCallId = `${u.uid.slice(0, 6)}_${d.id}`;
      const sharedStuId = `${u.uid.slice(0, 6)}_${c.studentId}`;
      const existingCall = await db.doc(`calls/${sharedCallId}`).get();
      if (!existingCall.exists) {
        batch.set(db.doc(`calls/${sharedCallId}`), {
          ...c,
          id: sharedCallId,
          studentId: sharedStuId,
          centerId: cid,
          campus: centerIdToDisplayName(cid),
          counselorUid: c.counselorUid || u.uid,
        });
        count += 1;
      }
    }

    if (count > 0) {
      await batch.commit();
    }

    console.log(
      `BACKFILLED: uid=${u.uid} email=${email} role=${effectiveRole} centers=${effectiveCenters.join(',')} copiedDocs=${count}`
    );
  }
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
