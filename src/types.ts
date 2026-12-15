export const APPROVED_CAMPUSES = ['Bengaluru', 'Lucknow', 'Noida', 'Pune'] as const;
export type Campus = (typeof APPROVED_CAMPUSES)[number];

export function normalizeCampus(raw: unknown, fallback: Campus = 'Noida'): Campus {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (
    trimmed === 'Bengaluru' ||
    trimmed === 'Lucknow' ||
    trimmed === 'Noida' ||
    trimmed === 'Pune'
  ) {
    return trimmed;
  }
  if (trimmed === 'Delhi NCR') {
    return 'Noida';
  }
  return fallback;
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
  counselorName: string;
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
  campus: Campus;
  assignedCounselor: string;
  leadStatus: LeadTemperature;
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

export type NotificationType = 'followup' | 'overdue' | 'deadline' | 'task';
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
