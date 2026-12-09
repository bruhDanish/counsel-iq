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

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || `Request failed with status ${response.status}`);
  }
  return payload as T;
}

export function fetchLiveAssist(params: {
  transcriptLines: Array<{ speaker: string; text: string }>;
  knowledgeBase: KnowledgeBaseItem[];
  checklistItems: ChecklistItem[];
  studentContext: Partial<StudentProfile>;
}): Promise<LiveAssistResponse> {
  return postJson<LiveAssistResponse>('/api/live-assist', params);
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
  return postJson<CallAnalysisResult>('/api/analyze-call', params, signal);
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
  return postJson<{ transcript: string; callerContext?: CallerContextInfo }>('/api/transcribe', params, signal);
}

export function generateUnifiedFollowupPlan(params: {
  student: StudentProfile;
  calls: CallRecord[];
}): Promise<UnifiedFollowupPlan> {
  return postJson<UnifiedFollowupPlan>('/api/followup-plan', params);
}
