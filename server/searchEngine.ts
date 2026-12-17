import { getFirestore } from 'firebase-admin/firestore';
import {
  getFirebaseAdminApp,
  hasAdminServiceAccountCredentials,
  withTimeout,
  type AuthenticatedUser,
} from './auth.js';
import { onCacheInvalidate, TtlCache } from './cache.js';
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
  type CenterRecord,
  type KnowledgeBaseItem,
  type StudentNote,
  type StudentProfile,
  type TaskRecord,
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

interface CachedSearchCorpus {
  students: StudentProfile[];
  notes: Array<StudentNote & { studentName?: string }>;
  calls: CallRecord[];
  tasks: TaskRecord[];
  centers: CenterRecord[];
  notifications: AppNotification[];
  knowledgeBase: KnowledgeBaseItem[];
  users?: SearchableUserRecord[];
  institutions?: SearchableInstitutionRecord[];
}

const searchCorpusCache = new TtlCache<CachedSearchCorpus>(60_000, 32);

onCacheInvalidate(['leads', 'tasks', 'centers', 'users', 'institutions', 'search'], () => {
  searchCorpusCache.invalidate();
});

export function invalidateSearchCorpusCache(uid?: string): void {
  if (uid) {
    searchCorpusCache.invalidatePrefix(`${uid}::`);
    return;
  }
  searchCorpusCache.invalidate();
}

function buildCorpusCacheKey(actor: AuthenticatedUser): string {
  return `${actor.uid}::${actor.role}::${actor.institutionId ?? ''}::${actor.centerIds.slice().sort().join(',')}`;
}

async function fetchPrimaryNotesBatch(
  db: FirebaseFirestore.Firestore,
  actorUid: string,
  students: StudentProfile[],
  studentNameById: Map<string, string>
): Promise<Array<StudentNote & { studentName?: string }>> {
  const uniqueIds: Array<{ lookupId: string; publicStudentId: string }> = [];
  const seen = new Set<string>();

  for (const s of students) {
    if (uniqueIds.length >= 100) break;
    const rawLegacyId = (s as StudentProfile & { legacyStudentId?: string }).legacyStudentId;
    const lookupId = rawLegacyId?.trim() || s.id;
    if (!lookupId || seen.has(lookupId)) continue;
    seen.add(lookupId);
    uniqueIds.push({ lookupId, publicStudentId: s.id });
  }

  if (uniqueIds.length === 0) return [];

  const refs = uniqueIds.map(({ lookupId }) =>
    db.doc(`users/${actorUid}/students/${lookupId}/notes/primary`)
  );
  const snaps = await db.getAll(...refs);
  const results: Array<StudentNote & { studentName?: string }> = [];

  for (let i = 0; i < snaps.length; i += 1) {
    const docSnap = snaps[i];
    if (!docSnap.exists) continue;
    const data = docSnap.data() as Record<string, unknown>;
    const content = typeof data.content === 'string' ? data.content : '';
    if (!content.trim()) continue;
    const { publicStudentId, lookupId } = uniqueIds[i];
    results.push({
      noteId: typeof data.noteId === 'string' ? data.noteId : docSnap.id,
      studentId: publicStudentId || lookupId,
      studentName: studentNameById.get(publicStudentId) ?? studentNameById.get(lookupId),
      content,
      createdAt: toIsoString(data.createdAt) ?? '',
      updatedAt: toIsoString(data.updatedAt) ?? '',
      createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
      updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
    });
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

  const corpus = await searchCorpusCache.getOrLoad(buildCorpusCacheKey(actor), async () => {
    const db = getFirestore(getFirebaseAdminApp());
    const userWorkspaceRef = db.collection('users').doc(actor.uid);

    const [
      sharedWorkspace,
      authorizedTasks,
      authorizedCenters,
      notificationsSnap,
      kbSnap,
      usersSnap,
      institutionsSnap,
    ] = await withTimeout(
      Promise.all([
        listAuthorizedLeadsAndCalls(actor).catch(() => ({ leads: [], calls: [] })),
        listAuthorizedTasks(actor).catch(() => []),
        listAuthorizedCenters(actor).catch(() => []),
        userWorkspaceRef.collection('notifications').limit(150).get(),
        userWorkspaceRef.collection('knowledgeBase').limit(100).get(),
        canViewUsers
          ? actor.role === 'super_admin'
            ? db.collection('users').limit(200).get()
            : actor.institutionId
            ? db.collection('users').where('institutionId', '==', actor.institutionId).limit(200).get()
            : Promise.resolve(null)
          : Promise.resolve(null),
        canViewInstitutions
          ? actor.role === 'super_admin'
            ? db.collection('institutions').limit(50).get()
            : actor.institutionId
            ? db.collection('institutions').where('id', '==', actor.institutionId).limit(10).get()
            : Promise.resolve(null)
          : Promise.resolve(null),
      ]),
      10_000,
      'executeUniversalSearch.corpus'
    );

    // Production search strictly uses verified multi-center leads (never falls back to legacy/seeded subcollections)
    const students: StudentProfile[] = sharedWorkspace.leads;

    const studentNameById = new Map<string, string>();
    for (const s of students) {
      studentNameById.set(s.id, s.name);
      const rawLegacy = (s as StudentProfile & { legacyStudentId?: string }).legacyStudentId;
      if (rawLegacy) studentNameById.set(rawLegacy, s.name);
    }

    const notes = await fetchPrimaryNotesBatch(db, actor.uid, students, studentNameById);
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

    return {
      students,
      notes,
      calls,
      tasks: authorizedTasks,
      centers: authorizedCenters,
      notifications,
      knowledgeBase,
      users,
      institutions,
    };
  });

  return searchWorkspaceDataset({
    query: options.query,
    category: options.category,
    limit: options.limit,
    offset: options.offset,
    actor: actorMeta,
    students: corpus.students,
    notes: corpus.notes,
    calls: corpus.calls,
    tasks: corpus.tasks,
    centers: corpus.centers,
    notifications: corpus.notifications,
    knowledgeBase: corpus.knowledgeBase,
    users: corpus.users,
    institutions: corpus.institutions,
  });
}
