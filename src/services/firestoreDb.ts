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
import {
  INITIAL_CALLS,
  INITIAL_KNOWLEDGE_BASE,
  INITIAL_STUDENTS,
} from '../data/seedData';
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

  for (const student of INITIAL_STUDENTS) {
    batch.set(doc(db, 'users', uid, 'students', student.id), student);
  }
  for (const call of INITIAL_CALLS) {
    batch.set(doc(db, 'users', uid, 'calls', call.id), call);
  }
  for (const item of INITIAL_KNOWLEDGE_BASE) {
    batch.set(doc(db, 'users', uid, 'knowledgeBase', item.id), item);
  }

  batch.set(
    userDocRef(uid),
    {
      initializedAt: serverTimestamp(),
      schemaVersion: 1,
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

  const safeDisplayName = (
    user.displayName?.trim() ||
    user.email?.split('@')[0]?.trim() ||
    'Counselor'
  ).slice(0, 120);
  const safePhotoUrl =
    user.photoURL && /^https?:\/\//i.test(user.photoURL) ? user.photoURL.slice(0, 2048) : '';

  await setDoc(
    userDocRef(user.uid),
    {
      uid: user.uid,
      email: (user.email ?? '').slice(0, 320),
      displayName: safeDisplayName,
      photoURL: safePhotoUrl,
      lastLoginAt: serverTimestamp(),
    },
    { merge: true }
  );

  const existingSnap = await getDocs(query(userSubcollection(user.uid, 'students'), limit(1)));
  if (existingSnap.empty) {
    await seedInitialCollections(user.uid);
  } else {
    await migrateLegacyCampusesInWorkspace(user.uid).catch(() => {});
  }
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
    userSubcollection(uid, 'students'),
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
    userSubcollection(uid, 'calls'),
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const c = d.data() as CallRecord;
          return { ...c, campus: resolveMigratedCampusForRecord(d.id, c.campus) };
        })
        .sort((a, b) => b.date.localeCompare(a.date));
      callbacks.onCalls(rows);
    },
    (err) => callbacks.onError?.(err)
  );

  const unsubKb = onSnapshot(
    userSubcollection(uid, 'knowledgeBase'),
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
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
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
      if (!snap.exists()) {
        onChange(null);
        return;
      }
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
}

export async function deleteStudentNoteInDb(
  uid: string,
  studentId: string,
  noteId = 'primary'
): Promise<void> {
  if (!db) return;
  await deleteDoc(studentNoteDocRef(uid, studentId, noteId));
}

export function subscribeToNotificationsInDb(
  uid: string,
  onChange: (items: AppNotification[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!db) return () => {};
  return onSnapshot(
    userSubcollection(uid, 'notifications'),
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
