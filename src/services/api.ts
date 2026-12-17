import { auth } from '../lib/firebase';
import type {
  CallAnalysisResult,
  CallerContextInfo,
  CallRecord,
  ChecklistItem,
  KnowledgeBaseItem,
  LiveAssistResponse,
  StudentProfile,
  UnifiedFollowupPlan,
} from '../types';

function pickSafeStudentContext(student?: Partial<StudentProfile> | null) {
  if (!student) return undefined;
  return {
    id: student.id,
    name: student.name,
    parentName: student.parentName,
    preferredCourse: student.preferredCourse,
    campus: student.campus,
    assignedCounselor: student.assignedCounselor,
    leadStatus: student.leadStatus,
    preferredLanguage: student.preferredLanguage,
  };
}

async function getBearerToken(forceRefresh = false): Promise<string> {
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required. Please sign in to use AI features.');
  }
  return currentUser.getIdToken(forceRefresh);
}

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  // Never transmit Firebase auth tokens to external origins
  if (!url.startsWith('/api/')) {
    throw new Error('Blocked API request to non-internal endpoint.');
  }

  const execute = async (token: string) =>
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      signal,
    });

  let token = await getBearerToken(false);
  let response = await execute(token);

  // Retry once on 401 with a forced token refresh; avoid infinite retry loops
  if (response.status === 401 && !signal?.aborted) {
    token = await getBearerToken(true);
    response = await execute(token);
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error(payload?.error || 'Your session expired. Please sign in again.');
    }
    if (response.status === 403) {
      throw new Error(payload?.error || 'Access denied for this institution workspace.');
    }
    throw new Error(payload?.error || `Request failed with status ${response.status}`);
  }
  return payload as T;
}

export async function fetchLiveAssist(params: {
  transcriptLines: Array<{ speaker: string; text: string }>;
  knowledgeBase: KnowledgeBaseItem[];
  checklistItems: ChecklistItem[];
  studentContext: Partial<StudentProfile>;
  demoToken?: string | null;
}): Promise<LiveAssistResponse> {
  if (params.demoToken && params.demoToken.startsWith('demo.')) {
    const res = await fetch('/api/demo/live-assist', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.demoToken}`,
      },
      body: JSON.stringify({
        transcriptLines: params.transcriptLines,
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || `Demo Live Assist failed (${res.status})`);
    }
    return payload as LiveAssistResponse;
  }

  return postJson<LiveAssistResponse>('/api/live-assist', {
    transcriptLines: params.transcriptLines,
    knowledgeBase: params.knowledgeBase,
    checklistItems: params.checklistItems,
    studentContext: pickSafeStudentContext(params.studentContext),
  });
}

export function analyzeCallTranscript(
  params: {
    transcript: string;
    studentContext: Partial<StudentProfile>;
    previousStudentContext?: Partial<StudentProfile> | null;
    counselorName: string;
    knowledgeBase: KnowledgeBaseItem[];
    callerContext?: CallerContextInfo | null;
  },
  signal?: AbortSignal
): Promise<CallAnalysisResult> {
  return postJson<CallAnalysisResult>(
    '/api/analyze-call',
    {
      transcript: params.transcript,
      studentContext: pickSafeStudentContext(params.studentContext),
      previousStudentContext: pickSafeStudentContext(params.previousStudentContext),
      counselorName: params.counselorName,
      knowledgeBase: params.knowledgeBase,
      callerContext: params.callerContext ?? null,
    },
    signal
  );
}

export function transcribeAudioFile(
  params: {
    mimeType: string;
    base64Audio: string;
    studentContext?: Partial<StudentProfile>;
    counselorName?: string;
    knowledgeBase?: KnowledgeBaseItem[];
    speakerHint?: string;
    defaultSpeaker?: 'Counselor' | 'Student' | 'Parent';
    isLiveSegment?: boolean;
  },
  signal?: AbortSignal
): Promise<{ transcript: string; callerContext?: CallerContextInfo }> {
  return postJson<{ transcript: string; callerContext?: CallerContextInfo }>(
    '/api/transcribe',
    {
      mimeType: params.mimeType,
      base64Audio: params.base64Audio,
      studentContext: pickSafeStudentContext(params.studentContext),
      counselorName: params.counselorName,
      knowledgeBase: params.knowledgeBase ?? [],
      speakerHint: params.speakerHint,
      defaultSpeaker: params.defaultSpeaker,
      isLiveSegment: params.isLiveSegment,
    },
    signal
  );
}

export async function generateUnifiedFollowupPlan(
  params: {
    student: StudentProfile;
    calls: CallRecord[];
    demoToken?: string | null;
  },
  signal?: AbortSignal
): Promise<UnifiedFollowupPlan> {
  const scopedCalls = params.calls.filter((c) => c.studentId === params.student.id);
  const body = {
    student: {
      id: params.student.id,
      name: params.student.name,
      parentName: params.student.parentName,
      preferredCourse: params.student.preferredCourse,
      campus: params.student.campus,
      leadStatus: params.student.leadStatus,
      preferredLanguage: params.student.preferredLanguage,
    },
    calls: scopedCalls.map((c) => ({
      id: c.id,
      studentId: c.studentId,
      date: c.date,
      summaryBullets: c.summaryBullets,
      pendingQueries: c.pendingQueries,
      commitments: c.commitments.map((cm) => ({
        promise: cm.promise,
        status: cm.status,
      })),
    })),
  };

  if (params.demoToken) {
    const response = await fetch('/api/demo/followup-plan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.demoToken}`,
      },
      body: JSON.stringify(body),
      signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.error || 'Unable to generate follow-up brief in Demo Mode.');
    }
    return payload as UnifiedFollowupPlan;
  }

  return postJson<UnifiedFollowupPlan>('/api/followup-plan', body, signal);
}
