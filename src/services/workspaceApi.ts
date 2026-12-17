import { auth } from '../lib/firebase';
import type {
  BulkImportCommitResponse,
  BulkImportRowInput,
  BulkImportValidateResponse,
  CallRecord,
  CenterRecord,
  CommitmentItem,
  RecordingSessionRecord,
  StudentProfile,
  TaskPriority,
  TaskRecord,
  TaskStatus,
} from '../types';
import type { PlatformRole } from '../types/admin';

export interface StaffDirectoryMember {
  uid: string;
  name: string;
  email: string;
  role: PlatformRole;
  centerIds: string[];
  designation: string;
  teamLeadUid?: string | null;
  teamLeadName?: string | null;
  status: 'active' | 'disabled' | 'deleted';
}

export class WorkspaceApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'WorkspaceApiError';
    this.status = status;
    this.code = code;
  }
}

async function getBearerToken(forceRefresh = false): Promise<string> {
  const user = auth?.currentUser;
  if (!user) {
    throw new WorkspaceApiError('Authentication required.', 401);
  }
  return user.getIdToken(forceRefresh);
}

async function requestWorkspaceJson<T>(
  path: string,
  options?: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal }
): Promise<T> {
  if (!path.startsWith('/api/')) {
    throw new WorkspaceApiError('Blocked non-internal API request.', 403);
  }

  const execute = async (token: string) => {
    const controller = new AbortController();
    const onOuterAbort = () => controller.abort(options?.signal?.reason);
    if (options?.signal) {
      if (options.signal.aborted) {
        controller.abort(options.signal.reason);
      } else {
        options.signal.addEventListener('abort', onOuterAbort, { once: true });
      }
    }
    const timer = window.setTimeout(() => controller.abort(new Error('Workspace request timed out.')), 20_000);
    try {
      return await fetch(path, {
        method: options?.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(options?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      if (options?.signal?.aborted) {
        throw err;
      }
      if (controller.signal.aborted) {
        throw new WorkspaceApiError('Workspace request timed out. Please retry shortly.', 504, 'CLIENT_TIMEOUT');
      }
      throw new WorkspaceApiError(
        err instanceof Error ? err.message : 'Network error calling workspace API.',
        504
      );
    } finally {
      window.clearTimeout(timer);
      options?.signal?.removeEventListener('abort', onOuterAbort);
    }
  };

  let token = await getBearerToken(false);
  let res = await execute(token);

  if (res.status === 401 && !options?.signal?.aborted) {
    token = await getBearerToken(true);
    res = await execute(token);
  }

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new WorkspaceApiError(
      payload?.error || `Workspace request failed (${res.status}).`,
      res.status,
      payload?.code
    );
  }

  return payload as T;
}

// ===========================================================================
// Counseling Centers
// ===========================================================================

export async function fetchAuthorizedCenters(): Promise<CenterRecord[]> {
  const res = await requestWorkspaceJson<{ centers?: CenterRecord[] }>('/api/centers');
  if (!res || !Array.isArray(res.centers)) {
    throw new WorkspaceApiError('Unexpected centers payload from server.', 502, 'INVALID_PAYLOAD');
  }
  return res.centers.map((c) => ({
    ...c,
    adminUids: Array.isArray(c.adminUids) ? c.adminUids : [],
  }));
}

export async function createCenter(input: {
  name: string;
  code: string;
  location: string;
  description?: string;
  contactEmail?: string;
  contactPhone?: string;
  status?: 'active' | 'inactive';
  adminUids?: string[];
}): Promise<CenterRecord> {
  const res = await requestWorkspaceJson<{ center: CenterRecord }>('/api/centers', {
    method: 'POST',
    body: input,
  });
  return res.center;
}

export async function updateCenter(
  centerId: string,
  patch: {
    name?: string;
    code?: string;
    location?: string;
    description?: string;
    contactEmail?: string;
    contactPhone?: string;
    status?: 'active' | 'inactive';
    adminUids?: string[];
  }
): Promise<CenterRecord> {
  const res = await requestWorkspaceJson<{ center: CenterRecord }>(
    `/api/centers/${encodeURIComponent(centerId)}`,
    {
      method: 'PATCH',
      body: patch,
    }
  );
  return res.center;
}

export function deleteCenterIfUnused(centerId: string): Promise<{ deleted: boolean; id: string }> {
  return requestWorkspaceJson<{ deleted: boolean; id: string }>(
    `/api/centers/${encodeURIComponent(centerId)}`,
    { method: 'DELETE' }
  );
}

// ===========================================================================
// Staff Directory & Center Leads
// ===========================================================================

export async function fetchStaffDirectory(centerId?: string): Promise<StaffDirectoryMember[]> {
  const qs = centerId ? `?centerId=${encodeURIComponent(centerId)}` : '';
  const res = await requestWorkspaceJson<{ staff?: StaffDirectoryMember[] }>(
    `/api/staff/directory${qs}`
  );
  if (!res || !Array.isArray(res.staff)) {
    throw new WorkspaceApiError('Unexpected staff directory payload from server.', 502, 'INVALID_PAYLOAD');
  }
  return res.staff.map((m) => ({
    ...m,
    centerIds: Array.isArray(m.centerIds) ? m.centerIds : [],
  }));
}

export async function fetchAuthorizedLeadsAndCalls(centerId?: string): Promise<{
  students: StudentProfile[];
  calls: CallRecord[];
  scopedCenterIds: string[] | 'all';
}> {
  const qs = centerId ? `?centerId=${encodeURIComponent(centerId)}` : '';
  const res = await requestWorkspaceJson<{
    leads?: StudentProfile[];
    students?: StudentProfile[];
    calls?: CallRecord[];
    scopedCenterIds?: string[] | 'all';
  }>(`/api/leads${qs}`);

  const rawStudents = Array.isArray(res?.students)
    ? res.students
    : Array.isArray(res?.leads)
      ? res.leads
      : null;

  if (!rawStudents || !Array.isArray(res?.calls)) {
    throw new WorkspaceApiError(
      'Unexpected leads and calls payload structure from server.',
      502,
      'INVALID_PAYLOAD'
    );
  }

  return {
    students: rawStudents.map((s) => ({
      ...s,
      doNotPitch: Array.isArray(s.doNotPitch) ? s.doNotPitch : [],
    })),
    calls: res.calls,
    scopedCenterIds: res.scopedCenterIds ?? 'all',
  };
}

export async function createCenterLeadRecord(input: {
  id?: string;
  name: string;
  parentName?: string;
  preferredCourse: string;
  campus?: string;
  centerId?: string;
  leadStatus?: 'Hot' | 'Warm' | 'Cold';
  phone: string;
  email?: string;
  preferredLanguage?: string;
  assignedCounselorUid?: string;
  assignedCounselor?: string;
  nextFollowUp?: string;
  preCallBrief?: string;
  applicationDeadline?: string;
  tags?: string[];
  profileCategory?: 'existing' | 'lead';
}): Promise<StudentProfile> {
  const res = await requestWorkspaceJson<{ lead: StudentProfile }>('/api/leads', {
    method: 'POST',
    body: {
      id: input.id,
      name: input.name,
      parentName: input.parentName || 'Not provided',
      preferredCourse: input.preferredCourse,
      centerId: input.centerId || 'ctr_pune',
      leadStatus: input.leadStatus ?? 'Warm',
      phone: input.phone ?? '',
      email: input.email ?? '',
      preferredLanguage: input.preferredLanguage || 'English',
      assignedCounselorUid: input.assignedCounselorUid,
      assignedCounselor: input.assignedCounselor,
      nextFollowUp: input.nextFollowUp || 'Tomorrow, 11:00 AM',
      preCallBrief: input.preCallBrief || '',
      applicationDeadline: input.applicationDeadline ?? '',
      profileCategory: input.profileCategory === 'existing' ? 'existing' : 'lead',
    },
  });
  return res.lead;
}

export async function updateCenterLeadRecord(
  leadId: string,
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
    preferredLanguage: string;
    preCallBrief: string;
    nextFollowUp: string;
    applicationDeadline: string;
  }>
): Promise<StudentProfile> {
  const res = await requestWorkspaceJson<{ lead: StudentProfile }>(
    `/api/leads/${encodeURIComponent(leadId)}`,
    {
      method: 'PATCH',
      body: patch,
    }
  );
  return res.lead;
}

// ===========================================================================
// Counselor Tasks
// ===========================================================================

export async function fetchAuthorizedTasks(filters?: {
  centerId?: string;
  assignedToUid?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueDate?: string;
}): Promise<TaskRecord[]> {
  const sp = new URLSearchParams();
  if (filters?.centerId) sp.set('centerId', filters.centerId);
  if (filters?.assignedToUid) sp.set('assignedToUid', filters.assignedToUid);
  if (filters?.priority) sp.set('priority', filters.priority);
  if (filters?.status) sp.set('status', filters.status);
  if (filters?.dueDate) sp.set('dueDate', filters.dueDate);
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  const res = await requestWorkspaceJson<{ tasks?: TaskRecord[] }>(`/api/tasks${qs}`);
  if (!res || !Array.isArray(res.tasks)) {
    throw new WorkspaceApiError('Unexpected tasks payload from server.', 502, 'INVALID_PAYLOAD');
  }
  return res.tasks;
}

export async function createTask(input: {
  title: string;
  description?: string;
  studentId: string;
  centerId?: string;
  assignedToUid: string;
  priority: TaskPriority;
  dueDate: string;
  dueTime?: string;
}): Promise<TaskRecord> {
  const res = await requestWorkspaceJson<{ task: TaskRecord }>('/api/tasks', {
    method: 'POST',
    body: input,
  });
  return res.task;
}

export async function updateTask(
  taskId: string,
  patch: {
    title?: string;
    description?: string;
    assignedToUid?: string;
    priority?: TaskPriority;
    dueDate?: string;
    dueTime?: string;
    status?: TaskStatus;
  }
): Promise<TaskRecord> {
  const res = await requestWorkspaceJson<{ task: TaskRecord }>(
    `/api/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      body: patch,
    }
  );
  return res.task;
}

export function deleteTask(taskId: string): Promise<{ deleted: boolean; id: string }> {
  return requestWorkspaceJson<{ deleted: boolean; id: string }>(
    `/api/tasks/${encodeURIComponent(taskId)}`,
    { method: 'DELETE' }
  );
}

// ===========================================================================
// Student-Isolated Call History & Commitments
// ===========================================================================

export async function fetchStudentCalls(
  studentId: string,
  signal?: AbortSignal
): Promise<{ student: StudentProfile; calls: CallRecord[] }> {
  const res = await requestWorkspaceJson<{ student?: StudentProfile; calls?: CallRecord[] }>(
    `/api/leads/${encodeURIComponent(studentId)}/calls`,
    { signal }
  );
  if (!res?.student || !Array.isArray(res.calls)) {
    throw new WorkspaceApiError('Unexpected student calls payload from server.', 502, 'INVALID_PAYLOAD');
  }
  return { student: res.student, calls: res.calls };
}

export function createCenterCallRecord(
  call: Omit<CallRecord, 'id' | 'counselorName' | 'campus' | 'centerId' | 'counselorUid'> & { id?: string }
): Promise<{ call: CallRecord; student: StudentProfile }> {
  return requestWorkspaceJson<{ call: CallRecord; student: StudentProfile }>('/api/calls', {
    method: 'POST',
    body: call,
  });
}

export async function updateCallCommitmentsRecord(
  callId: string,
  commitments: CommitmentItem[]
): Promise<CallRecord> {
  const res = await requestWorkspaceJson<{ call: CallRecord }>(
    `/api/calls/${encodeURIComponent(callId)}/commitments`,
    {
      method: 'PATCH',
      body: { commitments },
    }
  );
  return res.call;
}

// ===========================================================================
// Recording Analyzer Session Persistence
// ===========================================================================

export async function fetchRecordingSessions(): Promise<RecordingSessionRecord[]> {
  const res = await requestWorkspaceJson<{ sessions?: RecordingSessionRecord[] }>(
    '/api/recording-sessions'
  );
  return Array.isArray(res?.sessions) ? res.sessions : [];
}

export async function saveRecordingSessionCheckpoint(
  session: RecordingSessionRecord
): Promise<RecordingSessionRecord> {
  const res = await requestWorkspaceJson<{ session: RecordingSessionRecord }>(
    `/api/recording-sessions/${encodeURIComponent(session.sessionId)}`,
    {
      method: 'PUT',
      body: session,
    }
  );
  return res.session;
}

export function deleteRecordingSessionCheckpoint(
  sessionId: string
): Promise<{ deleted: boolean; sessionId: string }> {
  return requestWorkspaceJson<{ deleted: boolean; sessionId: string }>(
    `/api/recording-sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' }
  );
}

// ===========================================================================
// Bulk CSV Student / Lead Import
// ===========================================================================

export function validateBulkLeadImportApi(params: {
  defaultCenterId?: string;
  rows: BulkImportRowInput[];
}): Promise<BulkImportValidateResponse> {
  return requestWorkspaceJson<BulkImportValidateResponse>('/api/leads/import/validate', {
    method: 'POST',
    body: params,
  });
}

export function commitBulkLeadImportApi(params: {
  importJobId: string;
  defaultCenterId?: string;
  duplicatePolicy: 'skip' | 'allow_selected';
  rows: BulkImportRowInput[];
}): Promise<BulkImportCommitResponse> {
  return requestWorkspaceJson<BulkImportCommitResponse>('/api/leads/import', {
    method: 'POST',
    body: params,
  });
}
