import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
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
import type {
  CallRecord,
  CommitmentItem,
  KnowledgeBaseItem,
  StudentProfile,
} from '../types';

function userDocRef(uid: string) {
  if (!db) throw new Error('Firestore is not initialized.');
  return doc(db, 'users', uid);
}

function userSubcollection(uid: string, name: 'students' | 'calls' | 'knowledgeBase') {
  if (!db) throw new Error('Firestore is not initialized.');
  return collection(db, 'users', uid, name);
}

function notepadDocRef(uid: string) {
  if (!db) throw new Error('Firestore is not initialized.');
  return doc(db, 'users', uid, 'meta', 'notepad');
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

/**
 * Initiates the authenticated user's Cloud Firestore workspace:
 * creates/updates their user profile document and seeds starter collections on first login.
 */
export async function initializeUserDatabase(user: User): Promise<void> {
  if (!db) return;

  await setDoc(
    userDocRef(user.uid),
    {
      uid: user.uid,
      email: user.email ?? '',
      displayName: user.displayName ?? user.email?.split('@')[0] ?? 'Counselor',
      photoURL: user.photoURL ?? '',
      lastLoginAt: serverTimestamp(),
    },
    { merge: true }
  );

  const existingSnap = await getDocs(query(userSubcollection(user.uid, 'students'), limit(1)));
  if (existingSnap.empty) {
    await seedInitialCollections(user.uid);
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
      const rows = snap.docs.map((d) => d.data() as StudentProfile);
      callbacks.onStudents(rows);
    },
    (err) => callbacks.onError?.(err)
  );

  const unsubCalls = onSnapshot(
    userSubcollection(uid, 'calls'),
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as CallRecord)
        .sort((a, b) => b.date.localeCompare(a.date));
      callbacks.onCalls(rows);
    },
    (err) => callbacks.onError?.(err)
  );

  const unsubKb = onSnapshot(
    userSubcollection(uid, 'knowledgeBase'),
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as KnowledgeBaseItem)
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
  await setDoc(doc(db, 'users', uid, 'students', student.id), student);
}

export async function saveCallAnalysisToDb(
  uid: string,
  newCall: CallRecord,
  updatedStudent: StudentProfile
): Promise<void> {
  if (!db) return;
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid, 'calls', newCall.id), newCall);
  batch.set(doc(db, 'users', uid, 'students', updatedStudent.id), updatedStudent, { merge: true });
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
  await setDoc(doc(db, 'users', uid, 'knowledgeBase', item.id), item);
}

export async function resetWorkspaceInDb(uid: string): Promise<void> {
  if (!db) return;

  const subcollections: Array<'students' | 'calls' | 'knowledgeBase'> = [
    'students',
    'calls',
    'knowledgeBase',
  ];

  const batch = writeBatch(db);
  for (const name of subcollections) {
    const snap = await getDocs(userSubcollection(uid, name));
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
  }
  await batch.commit();

  await seedInitialCollections(uid);
}

export function subscribeToNotepadInDb(
  uid: string,
  onChange: (content: string) => void
): Unsubscribe {
  if (!db) return () => {};
  return onSnapshot(notepadDocRef(uid), (snap) => {
    if (snap.exists()) {
      const data = snap.data() as { content?: string };
      if (typeof data.content === 'string') {
        onChange(data.content);
      }
    }
  });
}

export async function saveNotepadToDb(uid: string, content: string): Promise<void> {
  if (!db) return;
  await setDoc(
    notepadDocRef(uid),
    {
      content,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}
