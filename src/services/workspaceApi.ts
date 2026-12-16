import { auth } from '../lib/firebase';
import type {
  CallRecord,
  CenterRecord,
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
  options?: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown }
): Promise<T> {
  if (!path.startsWith('/api/')) {
    throw new WorkspaceApiError('Blocked non-internal API request.', 403);
  }

  const execute = async (token: string) =>
    fetch(path, {
      method: options?.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

  let token = await getBearerToken(false);
  let res = await execute(token);

  if (res.status === 401) {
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
  const res = await requestWorkspaceJson<{ centers: CenterRecord[] }>('/api/centers');
  return res.centers;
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
  const res = await requestWorkspaceJson<{ staff: StaffDirectoryMember[] }>(
    `/api/staff/directory${qs}`
  );
  return res.staff;
}

export function fetchAuthorizedLeadsAndCalls(centerId?: string): Promise<{
  students: StudentProfile[];
  calls: CallRecord[];
  scopedCenterIds: string[] | 'all';
}> {
  const qs = centerId ? `?centerId=${encodeURIComponent(centerId)}` : '';
  return requestWorkspaceJson(`/api/leads${qs}`);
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
  assignedToUid?: string;
  assignedCounselor?: string;
  applicationDeadline?: string;
  tags?: string[];
  profileCategory?: 'student' | 'lead';
}): Promise<StudentProfile> {
  const res = await requestWorkspaceJson<{ lead: StudentProfile }>('/api/leads', {
    method: 'POST',
    body: input,
  });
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
  const res = await requestWorkspaceJson<{ tasks: TaskRecord[] }>(`/api/tasks${qs}`);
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
