import { getFirestore } from 'firebase-admin/firestore';
import { getFirebaseAdminApp, hasAdminServiceAccountCredentials, type AuthenticatedUser } from './auth.js';
import { hasPermission } from './permissions.js';
import {
  listAuthorizedCenters,
  listAuthorizedLeadsAndCalls,
  listAuthorizedTasks,
} from './workspaceStore.js';
import {
  searchWorkspaceDataset,
  type SearchableInstitutionRecord,
  type SearchableUserRecord,
} from '../src/utils/universalSearchBuilder.js';
import type { SearchCategory, SearchResponse } from '../src/types/search.js';
import {
  normalizeCampus,
  type AppNotification,
  type CallRecord,
  type KnowledgeBaseItem,
  type StudentNote,
  type StudentProfile,
} from '../src/types.js';

export interface ExecuteSearchOptions {
  query: string;
  category?: SearchCategory;
  limit: number;
  offset: number;
}

function toIsoString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return undefined;
}

async function fetchNotesForStudents(
  studentRefs: FirebaseFirestore.DocumentReference[],
  studentNameById: Map<string, string>
): Promise<Array<StudentNote & { studentName?: string }>> {
  const results: Array<StudentNote & { studentName?: string }> = [];
  const BATCH_SIZE = 25;

  for (let i = 0; i < studentRefs.length; i += BATCH_SIZE) {
    const batch = studentRefs.slice(i, i + BATCH_SIZE);
    const snaps = await Promise.all(
      batch.map((ref) => ref.collection('notes').limit(15).get())
    );
    for (let idx = 0; idx < snaps.length; idx += 1) {
      const snap = snaps[idx];
      const studentId = batch[idx].id;
      const studentName = studentNameById.get(studentId);
      for (const docSnap of snap.docs) {
        const data = docSnap.data() as Record<string, unknown>;
        const content = typeof data.content === 'string' ? data.content : '';
        if (!content.trim()) continue;
        results.push({
          noteId: typeof data.noteId === 'string' ? data.noteId : docSnap.id,
          studentId: typeof data.studentId === 'string' ? data.studentId : studentId,
          studentName,
          content,
          createdAt: toIsoString(data.createdAt) ?? '',
          updatedAt: toIsoString(data.updatedAt) ?? '',
          createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
          updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
        });
      }
    }
  }

  return results;
}

export async function executeUniversalSearch(
  actor: AuthenticatedUser,
  options: ExecuteSearchOptions
): Promise<SearchResponse> {
  const canAccessAdmin = actor.role === 'super_admin' || actor.role === 'admin';
  const canViewUsers = canAccessAdmin && hasPermission(actor.role, actor.permissions, 'users.view');
  const canViewInstitutions =
    canAccessAdmin && hasPermission(actor.role, actor.permissions, 'institutions.view');
  const canViewAuditLogs =
    canAccessAdmin && hasPermission(actor.role, actor.permissions, 'audit_logs.view');

  const actorMeta = {
    role: actor.role,
    institutionId: actor.institutionId,
    canAccessAdmin,
    canViewUsers,
    canViewInstitutions,
    canViewAuditLogs,
  };

  if (!hasAdminServiceAccountCredentials()) {
    return searchWorkspaceDataset({
      query: options.query,
      category: options.category,
      limit: options.limit,
      offset: options.offset,
      actor: actorMeta,
      students: [],
      notes: [],
      calls: [],
      notifications: [],
      knowledgeBase: [],
    });
  }

  const db = getFirestore(getFirebaseAdminApp());
  const userWorkspaceRef = db.collection('users').doc(actor.uid);

  const [
    sharedWorkspace,
    authorizedTasks,
    authorizedCenters,
    legacyStudentsSnap,
    notificationsSnap,
    kbSnap,
    usersSnap,
    institutionsSnap,
  ] = await Promise.all([
    listAuthorizedLeadsAndCalls(actor).catch(() => ({ leads: [], calls: [] })),
    listAuthorizedTasks(actor).catch(() => []),
    listAuthorizedCenters(actor).catch(() => []),
    userWorkspaceRef.collection('students').limit(500).get(),
    userWorkspaceRef.collection('notifications').limit(300).get(),
    userWorkspaceRef.collection('knowledgeBase').limit(200).get(),
    canViewUsers
      ? actor.role === 'super_admin'
        ? db.collection('users').limit(300).get()
        : actor.institutionId
        ? db.collection('users').where('institutionId', '==', actor.institutionId).limit(300).get()
        : Promise.resolve(null)
      : Promise.resolve(null),
    canViewInstitutions
      ? actor.role === 'super_admin'
        ? db.collection('institutions').limit(150).get()
        : actor.institutionId
        ? db.collection('institutions').where('id', '==', actor.institutionId).limit(10).get()
        : Promise.resolve(null)
      : Promise.resolve(null),
  ]);

  const students: StudentProfile[] =
    sharedWorkspace.leads.length > 0
      ? sharedWorkspace.leads
      : legacyStudentsSnap.docs.map((doc) => {
          const data = doc.data() as StudentProfile;
          const migratedCampus =
            data.campus === ('Delhi NCR' as string)
              ? doc.id === 'STU-105'
                ? 'Lucknow'
                : 'Noida'
              : normalizeCampus(data.campus);
          return {
            ...data,
            id: doc.id,
            campus: migratedCampus,
          };
        });

  const studentNameById = new Map<string, string>();
  for (const s of students) {
    studentNameById.set(s.id, s.name);
  }

  const notes = await fetchNotesForStudents(
    legacyStudentsSnap.docs.map((d) => d.ref),
    studentNameById
  );

  const calls: CallRecord[] = sharedWorkspace.calls;

  const notifications: AppNotification[] = notificationsSnap.docs.map((doc) => {
    const data = doc.data() as AppNotification;
    return {
      ...data,
      notificationId: data.notificationId || doc.id,
    };
  });

  const knowledgeBase: KnowledgeBaseItem[] = kbSnap.docs.map((doc) => {
    const data = doc.data() as KnowledgeBaseItem;
    const migratedCampus =
      data.campus === 'All Campuses'
        ? 'All Campuses'
        : data.campus === ('Delhi NCR' as string)
        ? doc.id === 'KB-06'
          ? 'Lucknow'
          : 'Noida'
        : normalizeCampus(data.campus);
    return {
      ...data,
      id: doc.id,
      campus: migratedCampus,
    };
  });

  const users: SearchableUserRecord[] | undefined = usersSnap
    ? usersSnap.docs.map((doc) => {
        const d = doc.data() as Record<string, unknown>;
        return {
          uid: doc.id,
          name: typeof d.displayName === 'string' ? d.displayName : typeof d.name === 'string' ? d.name : '',
          email: typeof d.email === 'string' ? d.email : '',
          role: typeof d.role === 'string' ? d.role : 'counselor',
          institutionId: typeof d.institutionId === 'string' ? d.institutionId : null,
          institutionName: typeof d.institutionName === 'string' ? d.institutionName : null,
          isDisabled: d.status === 'disabled' || Boolean(d.isDisabled),
        };
      })
    : undefined;

  const institutions: SearchableInstitutionRecord[] | undefined = institutionsSnap
    ? institutionsSnap.docs.map((doc) => {
        const d = doc.data() as Record<string, unknown>;
        return {
          id: doc.id,
          name: typeof d.name === 'string' ? d.name : '',
          code: typeof d.code === 'string' ? d.code : '',
          campuses: Array.isArray(d.campuses)
            ? d.campuses.filter((c): c is string => typeof c === 'string')
            : [],
          status: typeof d.status === 'string' ? d.status : 'active',
        };
      })
    : undefined;

  return searchWorkspaceDataset({
    query: options.query,
    category: options.category,
    limit: options.limit,
    offset: options.offset,
    actor: actorMeta,
    students,
    notes,
    calls,
    tasks: authorizedTasks,
    centers: authorizedCenters,
    notifications,
    knowledgeBase,
    users,
    institutions,
  });
}
