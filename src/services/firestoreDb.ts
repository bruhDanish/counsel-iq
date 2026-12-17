import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { INITIAL_KNOWLEDGE_BASE } from '../data/seedData';
import {
  normalizeCampus,
  type AppNotification,
  type CallRecord,
  type CommitmentItem,
  type KnowledgeBaseItem,
  type NotificationSettings,
  type StudentNote,
  type StudentProfile,
} from '../types';

const SESSION_INIT_STORAGE_PREFIX = 'counseliq_ws_init_v2_';
const LOGIN_TOUCH_INTERVAL_MS = 12 * 60 * 60 * 1000;
const initializedUidsInMemory = new Set<string>();
const knownExistingNotes = new Set<string>();

function noteCacheKey(uid: string, studentId: string, noteId: string) {
  return `${uid}::${studentId}::${noteId}`;
}

export function clearUserWorkspaceInitCache(uid?: string) {
  if (uid) {
    initializedUidsInMemory.delete(uid);
  } else {
    initializedUidsInMemory.clear();
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (uid) {
        sessionStorage.removeItem(`${SESSION_INIT_STORAGE_PREFIX}${uid}`);
      } else {
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
          const k = sessionStorage.key(i);
          if (k && k.startsWith(SESSION_INIT_STORAGE_PREFIX)) {
            sessionStorage.removeItem(k);
          }
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function markUidInitializedThisSession(uid: string) {
  initializedUidsInMemory.add(uid);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`${SESSION_INIT_STORAGE_PREFIX}${uid}`, '1');
    }
  } catch {
    // Ignore storage errors
  }
}

function isUidInitializedThisSession(uid: string): boolean {
  if (initializedUidsInMemory.has(uid)) return true;
  try {
    if (
      typeof sessionStorage !== 'undefined' &&
      sessionStorage.getItem(`${SESSION_INIT_STORAGE_PREFIX}${uid}`) === '1'
    ) {
      initializedUidsInMemory.add(uid);
      return true;
    }
  } catch {
    // Ignore storage errors
  }
  return false;
}

function userDocRef(uid: string) {
  if (!db) throw new Error('Firestore is not initialized.');
  return doc(db, 'users', uid);
}

function userSubcollection(
  uid: string,
  name: 'students' | 'calls' | 'knowledgeBase' | 'notifications'
) {
  if (!db) throw new Error('Firestore is not initialized.');
  return collection(db, 'users', uid, name);
}

function studentNoteDocRef(uid: string, studentId: string, noteId = 'primary') {
  if (!db) throw new Error('Firestore is not initialized.');
  return doc(db, 'users', uid, 'students', studentId, 'notes', noteId);
}

function notificationSettingsDocRef(uid: string) {
  if (!db) throw new Error('Firestore is not initialized.');
  return doc(db, 'users', uid, 'meta', 'notificationSettings');
}

async function seedInitialCollections(uid: string): Promise<void> {
  if (!db) return;
  const batch = writeBatch(db);

  // Never seed demo students (e.g., Aarav STU-101) or demo calls (CALL-501) into real production workspaces.
  const existingKbSnap = await getDocs(query(userSubcollection(uid, 'knowledgeBase'), limit(1)));
  if (existingKbSnap.empty) {
    for (const item of INITIAL_KNOWLEDGE_BASE) {
      batch.set(doc(db, 'users', uid, 'knowledgeBase', item.id), item);
    }
  }

  batch.set(
    userDocRef(uid),
    {
      initializedAt: serverTimestamp(),
      schemaVersion: 2,
    },
    { merge: true }
  );

  await batch.commit();
}

function resolveMigratedCampusForRecord(id: string, rawCampus: unknown): ReturnType<typeof normalizeCampus> {
  if (rawCampus === 'Delhi NCR') {
    if (id === 'STU-105' || id === 'CALL-504' || id === 'KB-06') return 'Lucknow';
    return 'Noida';
  }
  return normalizeCampus(rawCampus);
}

/**
 * Safely migrates any legacy 'Delhi NCR' workspace records to approved centres
 * ('Lucknow' for STU-105/CALL-504/KB-06, 'Noida' otherwise) without altering or deleting any other fields.
 */
async function migrateLegacyCampusesInWorkspace(uid: string): Promise<void> {
  if (!db) return;
  const targets: Array<{ col: 'students' | 'calls' | 'knowledgeBase' }> = [
    { col: 'students' },
    { col: 'calls' },
    { col: 'knowledgeBase' },
  ];
  const batch = writeBatch(db);
  let updates = 0;

  for (const { col } of targets) {
    const snap = await getDocs(userSubcollection(uid, col));
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      if (data.campus === 'Delhi NCR') {
        batch.update(d.ref, { campus: resolveMigratedCampusForRecord(d.id, data.campus) });
        updates += 1;
      }
    }
  }

  if (updates > 0) {
    await batch.commit();
  }
}

/**
 * Initiates the authenticated user's Cloud Firestore workspace:
 * creates/updates their user profile document and seeds starter collections on first login.
 */
export async function initializeUserDatabase(user: User): Promise<void> {
  if (!db) return;
  if (isUidInitializedThisSession(user.uid)) return;

  const safeDisplayName = (
    user.displayName?.trim() ||
    user.email?.split('@')[0]?.trim() ||
    'Counselor'
  ).slice(0, 120);
  const safeEmail = (user.email ?? '').slice(0, 320);
  const safePhotoUrl =
    user.photoURL && /^https?:\/\//i.test(user.photoURL) ? user.photoURL.slice(0, 2048) : '';

  const ref = userDocRef(user.uid);
  const existingUserSnap = await getDoc(ref);
  const data = existingUserSnap.exists()
    ? (existingUserSnap.data() as Record<string, unknown>)
    : null;

  const currentSchema = typeof data?.schemaVersion === 'number' ? data.schemaVersion : 0;
  const hasInitializedAt = Boolean(data?.initializedAt);
  const lastLoginMs =
    data?.lastLoginAt instanceof Timestamp ? data.lastLoginAt.toMillis() : 0;
  const loginStale = !lastLoginMs || Date.now() - lastLoginMs > LOGIN_TOUCH_INTERVAL_MS;
  const identityChanged =
    !data ||
    data.displayName !== safeDisplayName ||
    data.email !== safeEmail ||
    data.photoURL !== safePhotoUrl ||
    data.uid !== user.uid;

  if (identityChanged || loginStale || currentSchema < 2 || !hasInitializedAt) {
    try {
      await setDoc(
        ref,
        {
          uid: user.uid,
          email: safeEmail,
          displayName: safeDisplayName,
          photoURL: safePhotoUrl,
          ...(loginStale || !data?.lastLoginAt ? { lastLoginAt: serverTimestamp() } : {}),
          ...(hasInitializedAt ? {} : { initializedAt: serverTimestamp() }),
          ...(currentSchema >= 2 ? {} : { schemaVersion: 2 }),
        },
        { merge: true }
      );
    } catch (err) {
      // Backend /api/auth/session already maintains the authoritative user document via Admin SDK.
      // Do not fail workspace initialization if client rules restrict touching an admin-provisioned doc.
      console.warn(
        '[Workspace] Skipped optional client profile sync:',
        err instanceof Error ? err.message : 'permission warning'
      );
    }
  }

  if (!hasInitializedAt) {
    await seedInitialCollections(user.uid).catch(() => {});
    if (currentSchema < 2) {
      await migrateLegacyCampusesInWorkspace(user.uid).catch(() => {});
    }
  } else if (currentSchema < 2) {
    await migrateLegacyCampusesInWorkspace(user.uid).catch(() => {});
  }

  markUidInitializedThisSession(user.uid);
}

export function subscribeToUserKnowledgeBaseInDb(
  uid: string,
  onChange: (items: KnowledgeBaseItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!db) return () => {};
  return onSnapshot(
    query(userSubcollection(uid, 'knowledgeBase'), limit(150)),
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const item = d.data() as KnowledgeBaseItem;
          return {
            ...item,
            campus:
              item.campus === 'All Campuses'
                ? ('All Campuses' as const)
                : resolveMigratedCampusForRecord(d.id, item.campus),
          };
        })
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      onChange(rows);
    },
    (err) => onError?.(err)
  );
}

export function subscribeToUserWorkspace(
  uid: string,
  callbacks: {
    onStudents: (students: StudentProfile[]) => void;
    onCalls: (calls: CallRecord[]) => void;
    onKnowledgeBase: (items: KnowledgeBaseItem[]) => void;
    onError?: (err: Error) => void;
  }
): Unsubscribe {
  if (!db) return () => {};

  const unsubStudents = onSnapshot(
    query(userSubcollection(uid, 'students'), limit(250)),
    (snap) => {
      const rows = snap.docs.map((d) => {
        const s = d.data() as StudentProfile;
        return { ...s, campus: resolveMigratedCampusForRecord(d.id, s.campus) };
      });
      callbacks.onStudents(rows);
    },
    (err) => callbacks.onError?.(err)
  );

  const unsubCalls = onSnapshot(
    query(userSubcollection(uid, 'calls'), limit(150)),
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const c = d.data() as CallRecord;
          return { ...c, campus: resolveMigratedCampusForRecord(d.id, c.campus) };
        })
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      callbacks.onCalls(rows);
    },
    (err) => callbacks.onError?.(err)
  );

  const unsubKb = onSnapshot(
    query(userSubcollection(uid, 'knowledgeBase'), limit(150)),
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const item = d.data() as KnowledgeBaseItem;
          return {
            ...item,
            campus:
              item.campus === 'All Campuses'
                ? ('All Campuses' as const)
                : resolveMigratedCampusForRecord(d.id, item.campus),
          };
        })
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      callbacks.onKnowledgeBase(rows);
    },
    (err) => callbacks.onError?.(err)
  );

  return () => {
    unsubStudents();
    unsubCalls();
    unsubKb();
  };
}

export async function saveStudentToDb(uid: string, student: StudentProfile): Promise<void> {
  if (!db) return;
  const normalized: StudentProfile = { ...student, campus: normalizeCampus(student.campus) };
  await setDoc(doc(db, 'users', uid, 'students', normalized.id), normalized);
}

export async function saveCallAnalysisToDb(
  uid: string,
  newCall: CallRecord,
  updatedStudent: StudentProfile
): Promise<void> {
  if (!db) return;
  const normalizedCall: CallRecord = { ...newCall, campus: normalizeCampus(newCall.campus) };
  const normalizedStudent: StudentProfile = {
    ...updatedStudent,
    campus: normalizeCampus(updatedStudent.campus),
  };
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid, 'calls', normalizedCall.id), normalizedCall);
  batch.set(doc(db, 'users', uid, 'students', normalizedStudent.id), normalizedStudent, { merge: true });
  await batch.commit();
}

export async function updateCallCommitmentsInDb(
  uid: string,
  callId: string,
  commitments: CommitmentItem[]
): Promise<void> {
  if (!db) return;
  await updateDoc(doc(db, 'users', uid, 'calls', callId), { commitments });
}

export async function saveKnowledgeItemToDb(uid: string, item: KnowledgeBaseItem): Promise<void> {
  if (!db) return;
  const normalizedItem: KnowledgeBaseItem = {
    ...item,
    campus: item.campus === 'All Campuses' ? 'All Campuses' : normalizeCampus(item.campus),
  };
  await setDoc(doc(db, 'users', uid, 'knowledgeBase', normalizedItem.id), normalizedItem);
}

export async function resetWorkspaceInDb(uid: string): Promise<void> {
  if (!db) return;

  const existingStudentsSnap = await getDocs(userSubcollection(uid, 'students'));
  const deleteBatch = writeBatch(db);
  for (const stuDoc of existingStudentsSnap.docs) {
    const notesSnap = await getDocs(collection(db, 'users', uid, 'students', stuDoc.id, 'notes'));
    for (const noteDoc of notesSnap.docs) {
      deleteBatch.delete(noteDoc.ref);
    }
    deleteBatch.delete(stuDoc.ref);
  }

  const subcollections: Array<'calls' | 'knowledgeBase' | 'notifications'> = [
    'calls',
    'knowledgeBase',
    'notifications',
  ];

  for (const name of subcollections) {
    const snap = await getDocs(userSubcollection(uid, name));
    for (const d of snap.docs) {
      deleteBatch.delete(d.ref);
    }
  }
  await deleteBatch.commit();

  await seedInitialCollections(uid);
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export function subscribeToStudentNoteInDb(
  uid: string,
  studentId: string,
  onChange: (note: StudentNote | null) => void,
  onError?: (err: Error) => void,
  noteId = 'primary'
): Unsubscribe {
  if (!db) return () => {};
  return onSnapshot(
    studentNoteDocRef(uid, studentId, noteId),
    (snap) => {
      const key = noteCacheKey(uid, studentId, noteId);
      if (!snap.exists()) {
        knownExistingNotes.delete(key);
        onChange(null);
        return;
      }
      knownExistingNotes.add(key);
      const data = snap.data({ serverTimestamps: 'estimate' }) as {
        noteId?: string;
        studentId?: string;
        content?: string;
        createdAt?: unknown;
        updatedAt?: unknown;
        createdBy?: string;
        updatedBy?: string;
      };
      onChange({
        noteId: data.noteId ?? noteId,
        studentId: data.studentId ?? studentId,
        content: typeof data.content === 'string' ? data.content : '',
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
        createdBy: data.createdBy ?? uid,
        updatedBy: data.updatedBy ?? uid,
      });
    },
    (err) => onError?.(err)
  );
}

export async function saveStudentNoteToDb(
  uid: string,
  studentId: string,
  content: string,
  noteId = 'primary'
): Promise<void> {
  if (!db) return;
  const ref = studentNoteDocRef(uid, studentId, noteId);
  const key = noteCacheKey(uid, studentId, noteId);

  if (knownExistingNotes.has(key)) {
    try {
      await updateDoc(ref, {
        content,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
      return;
    } catch {
      knownExistingNotes.delete(key);
    }
  }

  const existing = await getDoc(ref);
  if (!existing.exists()) {
    await setDoc(ref, {
      noteId,
      studentId,
      content,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: uid,
      updatedBy: uid,
    });
  } else {
    await updateDoc(ref, {
      content,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  }
  knownExistingNotes.add(key);
}

export async function deleteStudentNoteInDb(
  uid: string,
  studentId: string,
  noteId = 'primary'
): Promise<void> {
  if (!db) return;
  knownExistingNotes.delete(noteCacheKey(uid, studentId, noteId));
  await deleteDoc(studentNoteDocRef(uid, studentId, noteId));
}

export function subscribeToNotificationsInDb(
  uid: string,
  onChange: (items: AppNotification[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!db) return () => {};
  return onSnapshot(
    query(userSubcollection(uid, 'notifications'), limit(200)),
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as AppNotification);
      onChange(rows);
    },
    (err) => onError?.(err)
  );
}

export async function syncNotificationsInDb(
  uid: string,
  upserts: AppNotification[],
  resolveIds: string[]
): Promise<void> {
  if (!db || (upserts.length === 0 && resolveIds.length === 0)) return;
  const batch = writeBatch(db);
  for (const item of upserts) {
    batch.set(doc(db, 'users', uid, 'notifications', item.notificationId), item, { merge: true });
  }
  for (const id of resolveIds) {
    batch.update(doc(db, 'users', uid, 'notifications', id), { status: 'resolved' });
  }
  await batch.commit();
}

export async function markNotificationReadInDb(
  uid: string,
  notificationId: string,
  readAt: string
): Promise<void> {
  if (!db) return;
  await updateDoc(doc(db, 'users', uid, 'notifications', notificationId), {
    status: 'read',
    readAt,
  });
}

export async function markAllNotificationsReadInDb(
  uid: string,
  notificationIds: string[],
  readAt: string
): Promise<void> {
  if (!db || notificationIds.length === 0) return;
  const batch = writeBatch(db);
  for (const id of notificationIds) {
    batch.update(doc(db, 'users', uid, 'notifications', id), {
      status: 'read',
      readAt,
    });
  }
  await batch.commit();
}

export function subscribeToNotificationSettingsInDb(
  uid: string,
  onChange: (settings: NotificationSettings) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!db) return () => {};
  return onSnapshot(
    notificationSettingsDocRef(uid),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<NotificationSettings>;
        if (
          typeof data.followUpHoursBefore === 'number' &&
          typeof data.deadlineDaysBefore === 'number' &&
          typeof data.urgentDeadlineHoursBefore === 'number'
        ) {
          onChange({
            followUpHoursBefore: data.followUpHoursBefore,
            deadlineDaysBefore: data.deadlineDaysBefore,
            urgentDeadlineHoursBefore: data.urgentDeadlineHoursBefore,
          });
        }
      }
    },
    (err) => onError?.(err)
  );
}

export async function saveNotificationSettingsInDb(
  uid: string,
  settings: NotificationSettings
): Promise<void> {
  if (!db) return;
  await setDoc(
    notificationSettingsDocRef(uid),
    {
      followUpHoursBefore: settings.followUpHoursBefore,
      deadlineDaysBefore: settings.deadlineDaysBefore,
      urgentDeadlineHoursBefore: settings.urgentDeadlineHoursBefore,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}
