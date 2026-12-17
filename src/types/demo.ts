import type {
  AppNotification,
  CallRecord,
  CenterRecord,
  KnowledgeBaseItem,
  StudentNote,
  StudentProfile,
  TaskRecord,
} from '../types';
import type { AdminPermission, PlatformRole } from './admin';

export type DemoPersonaKey = 'counselor' | 'admin' | 'lead' | 'super_admin';

export interface DemoPersonaSummary {
  key: DemoPersonaKey;
  label: string;
  role: PlatformRole;
  displayName: string;
  initials: string;
  designation: string;
  email: string;
  centerIds: string[];
  centerSummary: string;
  summary: string;
  permissions: AdminPermission[];
}

export interface DemoSessionInfo {
  token: string;
  expiresAt: string;
  persona: DemoPersonaSummary;
  isDemo: true;
}

export interface DemoWorkspacePayload {
  persona: DemoPersonaSummary;
  centers: CenterRecord[];
  counselors: Array<{
    uid: string;
    name: string;
    email: string;
    role: PlatformRole;
    centerIds: string[];
    designation: string;
    teamLeadUid?: string | null;
    teamLeadName?: string | null;
    status: 'active';
  }>;
  students: StudentProfile[];
  calls: CallRecord[];
  tasks: TaskRecord[];
  notifications: AppNotification[];
  knowledgeBase: KnowledgeBaseItem[];
  notesByStudent: Record<string, StudentNote>;
}
