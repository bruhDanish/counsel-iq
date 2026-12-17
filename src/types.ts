import type { PlatformRole } from './types/admin';

export const APPROVED_CAMPUSES = ['Bengaluru', 'Lucknow', 'Noida', 'Pune'] as const;
export type Campus = string;

export interface CenterRecord {
  id: string;
  code: string;
  name: string;
  location: string;
  description: string;
  contactEmail: string;
  contactPhone: string;
  status: 'active' | 'inactive';
  adminUids: string[];
  userCount?: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export function campusToCenterId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!s) return 'ctr_noida';
  if (s.startsWith('ctr_')) return s;
  if (s === 'bengaluru' || s === 'blr') return 'ctr_bengaluru';
  if (s === 'lucknow' || s === 'lko') return 'ctr_lucknow';
  if (s === 'noida' || s === 'noi' || s === 'delhi ncr') return 'ctr_noida';
  if (s === 'pune' || s === 'pun') return 'ctr_pune';
  return `ctr_${s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'noida'}`;
}

export function normalizeCampus(raw: unknown, fallback: Campus = 'Noida'): Campus {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed === 'Delhi NCR') {
    return 'Noida';
  }
  return trimmed;
}
export type LeadTemperature = 'Hot' | 'Warm' | 'Cold';
export type SentimentLabel = 'Positive' | 'Neutral' | 'Hesitant' | 'Concerned' | 'Not Present';
export type CommitmentStatus = 'Pending' | 'Completed' | 'Overdue';

export interface TranscriptTurn {
  id: string;
  speaker: 'Counselor' | 'Student' | 'Parent';
  channel: 'Mic (Ch 1)' | 'Loopback (Ch 2)';
  timestamp: string;
  text: string;
}

export interface ConcernItem {
  topic: string;
  detail: string;
  severity: 'high' | 'medium' | 'low';
}

export interface CommitmentItem {
  id: string;
  owner: 'Counselor' | 'Student' | 'Parent';
  promise: string;
  deadline: string;
  status: CommitmentStatus;
  createdAt: string;
}

export interface FollowupRecommendations {
  bestTimeToCall: string;
  openingTalkingPoints: string[];
  avoidMentioning: string[];
}

export interface EmailDraft {
  subject: string;
  body: string;
}

export interface IdentifiedSpeaker {
  speakerLabel: 'Counselor' | 'Student' | 'Parent';
  detectedName: string;
  confidence: 'High' | 'Medium' | 'Low';
  evidence: string;
}

export interface CallerContextInfo {
  callDirection: string;
  contextSummary: string;
  speakers: IdentifiedSpeaker[];
}

export interface CallAnalysisResult {
  summaryBullets: string[];
  studentInterests: string[];
  concernsAndObjections: ConcernItem[];
  pendingQueries: string[];
  commitmentsMade: Array<{
    owner: 'Counselor' | 'Student' | 'Parent';
    promise: string;
    deadline: string;
  }>;
  leadTemperature: LeadTemperature;
  leadRationale: string;
  studentSentiment: Exclude<SentimentLabel, 'Not Present'>;
  parentSentiment: SentimentLabel;
  detectedLanguage: string;
  talkToListenRatio: number;
  empathyScore: number;
  followupRecommendations: FollowupRecommendations;
  whatsappDraft: string;
  emailDraft: EmailDraft;
  atRiskFlag: boolean;
  atRiskReason: string;
}

export interface CallRecord {
  id: string;
  studentId: string;
  counselorUid?: string;
  counselorName: string;
  centerId?: string;
  campus: Campus;
  date: string;
  durationSec: number;
  source: 'Live Co-Pilot' | 'Uploaded Recording';
  transcript: string;
  detectedLanguage: string;
  summaryBullets: string[];
  studentInterests: string[];
  concernsAndObjections: ConcernItem[];
  pendingQueries: string[];
  commitments: CommitmentItem[];
  leadTemperature: LeadTemperature;
  leadRationale: string;
  studentSentiment: Exclude<SentimentLabel, 'Not Present'>;
  parentSentiment: SentimentLabel;
  talkToListenRatio: number;
  empathyScore: number;
  checklistCoveredCount: number;
  checklistTotalCount: number;
  followupRecommendations: FollowupRecommendations;
  whatsappDraft: string;
  emailDraft: EmailDraft;
  atRiskFlag: boolean;
  atRiskReason: string;
}

export interface StudentProfile {
  id: string;
  profileCategory?: 'existing' | 'lead';
  name: string;
  parentName: string;
  phone: string;
  email: string;
  preferredCourse: string;
  centerId?: string;
  campus: Campus;
  assignedCounselorUid?: string;
  assignedCounselor: string;
  assignedToRole?: PlatformRole;
  assignedByUid?: string;
  assignedAt?: string;
  ownerUid?: string;
  leadStatus: LeadTemperature;
  leadSource?: string;
  importJobId?: string;
  leadRationale: string;
  preferredLanguage: string;
  studentSentiment: Exclude<SentimentLabel, 'Not Present'>;
  parentSentiment: SentimentLabel;
  preCallBrief: string;
  doNotPitch: string[];
  nextFollowUp: string;
  applicationDeadline?: string;
  atRiskFlag: boolean;
  atRiskReason: string;
}

export interface StudentNote {
  noteId: string;
  studentId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'overdue';

export interface TaskRecord {
  id: string;
  title: string;
  description: string;
  studentId: string;
  studentName: string;
  centerId: string;
  centerName: string;
  assignedToUid: string;
  assignedToName: string;
  teamLeadUid?: string | null;
  createdByUid: string;
  createdByName: string;
  priority: TaskPriority;
  dueDate: string;
  dueTime?: string;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
}

export type NotificationType =
  | 'followup'
  | 'overdue'
  | 'deadline'
  | 'task'
  | 'task_assigned'
  | 'task_reassigned'
  | 'task_completed';
export type NotificationBucket = 'overdue' | 'today' | 'tomorrow' | 'upcoming' | 'earlier';
export type NotificationPriority = 'urgent' | 'high' | 'medium' | 'low';
export type NotificationStatus = 'unread' | 'read' | 'resolved';

export interface NotificationSettings {
  followUpHoursBefore: number;
  deadlineDaysBefore: number;
  urgentDeadlineHoursBefore: number;
}

export interface AppNotification {
  notificationId: string;
  userId: string;
  centerId?: string;
  studentId: string;
  studentName: string;
  relatedTaskId: string;
  type: NotificationType;
  title: string;
  description: string;
  dueAt: string;
  dueLabel: string;
  bucket: NotificationBucket;
  createdAt: string;
  readAt: string | null;
  status: NotificationStatus;
  priority: NotificationPriority;
  actionLabel: string;
}

export interface KnowledgeBaseItem {
  id: string;
  centerId?: string;
  campus: Campus | 'All Campuses';
  category: 'Fees' | 'Hostel' | 'Scholarships' | 'Placements' | 'Admissions' | 'Campus Life';
  title: string;
  content: string;
  updatedAt: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
}

export interface LiveCueCard {
  title: string;
  verifiedAnswer: string;
  sourceRef: string;
}

export interface LiveObjectionAlert {
  detected: boolean;
  category: string;
  severity: string;
  signal: string;
  suggestedCounter: string;
}

export interface LiveAssistResponse {
  cueCards: LiveCueCard[];
  objectionAlert: LiveObjectionAlert;
  coveredChecklistIds: string[];
  detectedLanguage: string;
}

export interface UnifiedFollowupPlan {
  thirtySecondBrief: string;
  priorityTalkingPoints: string[];
  unresolvedBlockers: string[];
  doNotPitch: string[];
  recommendedWindow: string;
}

export interface DemoScenario {
  id: string;
  title: string;
  studentId: string;
  languageLabel: string;
  description: string;
  turns: Array<{
    speaker: 'Counselor' | 'Student' | 'Parent';
    text: string;
  }>;
}

export interface CounselorProfile {
  name: string;
  initials: string;
  role: string;
  campus: Campus;
  avatarBg: string;
}

export type RecordingSessionStatus =
  | 'created'
  | 'uploading'
  | 'uploaded'
  | 'transcribing'
  | 'transcribed'
  | 'analyzing'
  | 'completed'
  | 'failed';

export interface RecordingFileMeta {
  name: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  hasLocalAudio?: boolean;
}

export interface RecordingSessionRecord {
  sessionId: string;
  studentId: string;
  studentName?: string;
  status: RecordingSessionStatus;
  uploadedFileMeta: RecordingFileMeta | null;
  speakerHint: string;
  transcript: string;
  callerContext: CallerContextInfo | null;
  analysis: CallAnalysisResult | null;
  saved: boolean;
  savedCallId?: string;
  errorMsg: string | null;
  statusMessage: string | null;
  isTranscriptionPaused: boolean;
  isAnalysisPaused: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BulkImportRowInput {
  rowNumber: number;
  clientRowKey: string;
  studentId?: string;
  name: string;
  parentName?: string;
  phone: string;
  email?: string;
  preferredCourse: string;
  centerQuery: string;
  assignedCounselorQuery?: string;
  assignedTeamLeadQuery?: string;
  preferredLanguage?: string;
  leadSource?: string;
  leadStatus?: string;
  remarks?: string;
  profileCategory?: 'existing' | 'lead';
  allowDuplicate?: boolean;
}

export interface BulkImportValidatedRow {
  rowNumber: number;
  clientRowKey: string;
  status: 'valid' | 'duplicate' | 'invalid';
  name: string;
  phone: string;
  email: string;
  preferredCourse: string;
  centerId?: string;
  centerName?: string;
  assignedCounselorUid?: string;
  assignedCounselorName?: string;
  assignedToRole?: string;
  assignedTeamLeadUid?: string | null;
  assignedTeamLeadName?: string | null;
  preferredLanguage: string;
  leadSource: string;
  leadStatus: LeadTemperature;
  remarks: string;
  errors: string[];
  duplicateReason?: string;
  existingLeadId?: string;
  allowDuplicate?: boolean;
}

export interface BulkImportValidateResponse {
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    duplicateRows: number;
    readyToImport: number;
  };
  rows: BulkImportValidatedRow[];
}

export interface BulkImportCommitResponse {
  importJobId: string;
  durationMs: number;
  summary: {
    totalRows: number;
    importedCount: number;
    skippedDuplicatesCount: number;
    failedCount: number;
  };
  importedLeads: StudentProfile[];
  skippedDuplicates: Array<{
    rowNumber: number;
    clientRowKey: string;
    name: string;
    reason: string;
    existingLeadId?: string;
  }>;
  failedRows: Array<{
    rowNumber: number;
    clientRowKey: string;
    name: string;
    reason: string;
  }>;
}
