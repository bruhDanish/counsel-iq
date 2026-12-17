import type {
  CenterRecord,
  StudentProfile,
  TaskPriority,
  TaskRecord,
  TaskStatus,
} from '../types';
import type { SearchResponse } from '../types/search';
import type {
  DemoPersonaKey,
  DemoPersonaSummary,
  DemoSessionInfo,
  DemoWorkspacePayload,
} from '../types/demo';

const DEMO_SESSION_STORAGE_KEY = 'counseliq_demo_session_v1';

export class DemoApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'DemoApiError';
    this.status = status;
  }
}

export function loadStoredDemoSession(): DemoSessionInfo | null {
  try {
    const raw = window.sessionStorage.getItem(DEMO_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoSessionInfo;
    if (!parsed?.token?.startsWith('demo.') || !parsed?.persona?.key) {
      window.sessionStorage.removeItem(DEMO_SESSION_STORAGE_KEY);
      return null;
    }
    if (parsed.expiresAt && new Date(parsed.expiresAt).getTime() <= Date.now()) {
      window.sessionStorage.removeItem(DEMO_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function persistDemoSession(session: DemoSessionInfo | null): void {
  try {
    if (!session) {
      window.sessionStorage.removeItem(DEMO_SESSION_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(DEMO_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearDemoSession(): void {
  persistDemoSession(null);
}

async function requestDemoJson<T>(
  path: string,
  demoToken: string | null,
  options?: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; signal?: AbortSignal }
): Promise<T> {
  if (!path.startsWith('/api/demo/')) {
    throw new DemoApiError('Blocked request outside isolated /api/demo namespace.', 403);
  }

  const headers: Record<string, string> = {};
  if (demoToken) {
    headers.Authorization = `Bearer ${demoToken}`;
  }
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options?.signal,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) {
      clearDemoSession();
    }
    throw new DemoApiError(
      payload?.error || `Demo request failed (${res.status})`,
      res.status
    );
  }

  return payload as T;
}

export async function fetchDemoPersonas(): Promise<DemoPersonaSummary[]> {
  const res = await requestDemoJson<{ personas?: DemoPersonaSummary[] }>(
    '/api/demo/personas',
    null
  );
  return Array.isArray(res?.personas) ? res.personas : [];
}

export async function startDemoSession(persona: DemoPersonaKey): Promise<DemoSessionInfo> {
  const session = await requestDemoJson<DemoSessionInfo>('/api/demo/session', null, {
    method: 'POST',
    body: { persona },
  });
  persistDemoSession(session);
  return session;
}

export async function fetchDemoWorkspace(demoToken: string): Promise<DemoWorkspacePayload> {
  const res = await requestDemoJson<DemoWorkspacePayload>('/api/demo/workspace', demoToken);
  return {
    ...res,
    centers: Array.isArray(res?.centers) ? res.centers : [],
    students: Array.isArray(res?.students) ? res.students : [],
    calls: Array.isArray(res?.calls) ? res.calls : [],
    tasks: Array.isArray(res?.tasks) ? res.tasks : [],
    counselors: Array.isArray(res?.counselors)
      ? res.counselors.map((c) => ({
          ...c,
          centerIds: Array.isArray(c.centerIds) ? c.centerIds : [],
        }))
      : [],
    knowledgeBase: Array.isArray(res?.knowledgeBase) ? res.knowledgeBase : [],
    notifications: Array.isArray(res?.notifications) ? res.notifications : [],
  };
}

export function createDemoCenter(
  demoToken: string,
  input: {
    name: string;
    code: string;
    location: string;
    description?: string;
    contactEmail?: string;
  }
): Promise<CenterRecord> {
  return requestDemoJson<{ center: CenterRecord }>('/api/demo/centers', demoToken, {
    method: 'POST',
    body: input,
  }).then((r) => r.center);
}

export function createDemoLead(
  demoToken: string,
  input: {
    name: string;
    preferredCourse: string;
    centerId: string;
    phone: string;
    leadStatus?: 'Hot' | 'Warm' | 'Cold';
    assignedCounselorUid?: string;
    parentName?: string;
    email?: string;
    preferredLanguage?: string;
    nextFollowUp?: string;
    preCallBrief?: string;
    applicationDeadline?: string;
    profileCategory?: 'existing' | 'lead';
  }
): Promise<StudentProfile> {
  return requestDemoJson<{ lead: StudentProfile }>('/api/demo/leads', demoToken, {
    method: 'POST',
    body: input,
  }).then((r) => r.lead);
}

export function updateDemoLead(
  demoToken: string,
  leadId: string,
  patch: Partial<{
    name: string;
    parentName: string;
    phone: string;
    email: string;
    preferredCourse: string;
    centerId: string;
    assignedCounselorUid: string;
    leadStatus: 'Hot' | 'Warm' | 'Cold';
    preferredLanguage: string;
    nextFollowUp: string;
    applicationDeadline: string;
  }>
): Promise<StudentProfile> {
  return requestDemoJson<{ lead: StudentProfile }>(
    `/api/demo/leads/${encodeURIComponent(leadId)}`,
    demoToken,
    {
      method: 'PATCH',
      body: patch,
    }
  ).then((r) => r.lead);
}

export function createDemoTask(
  demoToken: string,
  input: {
    title: string;
    description?: string;
    studentId: string;
    centerId?: string;
    assignedToUid: string;
    priority: TaskPriority;
    dueDate: string;
    dueTime?: string;
  }
): Promise<TaskRecord> {
  return requestDemoJson<{ task: TaskRecord }>('/api/demo/tasks', demoToken, {
    method: 'POST',
    body: input,
  }).then((r) => r.task);
}

export function updateDemoTask(
  demoToken: string,
  taskId: string,
  patch: {
    status?: TaskStatus;
    assignedToUid?: string;
    priority?: TaskPriority;
  }
): Promise<TaskRecord> {
  return requestDemoJson<{ task: TaskRecord }>(
    `/api/demo/tasks/${encodeURIComponent(taskId)}`,
    demoToken,
    {
      method: 'PATCH',
      body: patch,
    }
  ).then((r) => r.task);
}

export function searchDemoWorkspace(
  demoToken: string,
  params: {
    query: string;
    category?: string;
    limit?: number;
    offset?: number;
    signal?: AbortSignal;
  }
): Promise<SearchResponse> {
  const sp = new URLSearchParams({
    q: params.query,
    limit: String(params.limit ?? 24),
    offset: String(params.offset ?? 0),
  });
  if (params.category) {
    sp.set('category', params.category);
  }
  return requestDemoJson<SearchResponse>(`/api/demo/search?${sp.toString()}`, demoToken, {
    signal: params.signal,
  });
}
