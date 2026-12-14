export type SearchCategory =
  | 'students'
  | 'notes'
  | 'calls'
  | 'tasks'
  | 'deadlines'
  | 'navigation'
  | 'resources';

export type SearchNavTab =
  | 'copilot'
  | 'recording'
  | 'students'
  | 'radar'
  | 'analytics'
  | 'blueprint'
  | 'notifications'
  | 'admin';

export type SearchAdminSection =
  | 'overview'
  | 'users'
  | 'admins'
  | 'institutions'
  | 'invitations'
  | 'audit'
  | 'permissions'
  | 'settings';

export interface SearchDeepLinkTarget {
  tab: SearchNavTab;
  studentId?: string;
  callId?: string;
  commitmentId?: string;
  notificationId?: string;
  openNotepad?: boolean;
  adminSection?: SearchAdminSection;
  adminSearchTerm?: string;
  kbCampus?: string;
  highlightTerm?: string;
}

export interface SearchResultItem {
  id: string;
  category: SearchCategory;
  title: string;
  subtitle?: string;
  snippet?: string;
  badge?: string;
  meta?: string;
  score: number;
  matchedField: string;
  target: SearchDeepLinkTarget;
}

export interface SearchCategoryCount {
  category: SearchCategory;
  label: string;
  count: number;
}

export interface SearchResponse {
  query: string;
  totalCount: number;
  returnedCount: number;
  hasMore: boolean;
  offset: number;
  limit: number;
  tookMs: number;
  categoryCounts: SearchCategoryCount[];
  results: SearchResultItem[];
}

export const SEARCH_CATEGORY_LABELS: Record<SearchCategory, string> = {
  students: 'Students & Leads',
  notes: 'Notes',
  calls: 'Calls & Recordings',
  tasks: 'Tasks & Follow-ups',
  deadlines: 'Deadlines & Notifications',
  navigation: 'Modules & Navigation',
  resources: 'Knowledge & Directory',
};

export const SEARCH_CATEGORY_ORDER: SearchCategory[] = [
  'students',
  'notes',
  'calls',
  'tasks',
  'deadlines',
  'navigation',
  'resources',
];
