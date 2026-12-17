import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  Code2,
  Database,
  FileAudio,
  Headphones,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { auth, isFirebaseConfigured } from './lib/firebase';
import { AdminApiError, fetchAuthSession } from './services/adminApi';
import type { AuthSessionInfo, PlatformRole } from './types/admin';
import type { DemoPersonaKey, DemoSessionInfo } from './types/demo';
import {
  clearDemoSession,
  createDemoLead,
  createDemoTask,
  fetchDemoWorkspace,
  loadStoredDemoSession,
  startDemoSession,
  updateDemoLead,
  updateDemoTask,
} from './services/demoApi';
import {
  createCenterCallRecord,
  createCenterLeadRecord,
  createTask,
  deleteTask,
  fetchAuthorizedCenters,
  fetchAuthorizedLeadsAndCalls,
  fetchAuthorizedTasks,
  fetchStaffDirectory,
  fetchStudentCalls,
  updateCallCommitmentsRecord,
  updateCenterLeadRecord,
  updateTask,
  type StaffDirectoryMember,
} from './services/workspaceApi';
import {
  generateUniqueStudentId,
  isMismatchedLegacySeedCall,
} from './utils/callIsolation';
import {
  clearUserWorkspaceInitCache,
  initializeUserDatabase,
  markAllNotificationsReadInDb,
  markNotificationReadInDb,
  resetWorkspaceInDb,
  saveCallAnalysisToDb,
  saveKnowledgeItemToDb,
  saveNotificationSettingsInDb,
  subscribeToNotificationSettingsInDb,
  subscribeToNotificationsInDb,
  subscribeToUserKnowledgeBaseInDb,
  syncNotificationsInDb,
  updateCallCommitmentsInDb,
} from './services/firestoreDb';
import AuthScreen from './components/AuthScreen';
import type {
  AppNotification,
  CallAnalysisResult,
  CallRecord,
  CenterRecord,
  KnowledgeBaseItem,
  NotificationSettings,
  StudentProfile,
  TaskPriority,
  TaskRecord,
  TaskStatus,
} from './types';
import { campusToCenterId } from './types';
import {
  COUNSELORS,
  INITIAL_CALLS,
  INITIAL_KNOWLEDGE_BASE,
  INITIAL_STUDENTS,
  LIVE_DEMO_SCENARIOS,
  MANDATORY_CHECKLIST,
} from './data/seedData';
import { LiveCopilotProvider, useLiveCopilot } from './contexts/LiveCopilotContext';
import { RecordingAnalyzerProvider } from './contexts/RecordingAnalyzerContext';
import LiveCopilotView from './components/LiveCopilotView';
import RecordingAnalyzerView from './components/RecordingAnalyzerView';
import StudentDirectoryView from './components/StudentDirectoryView';
import SuccessRadarView from './components/SuccessRadarView';
import AnalyticsKnowledgeView from './components/AnalyticsKnowledgeView';
import FastApiBlueprintView from './components/FastApiBlueprintView';
import NotificationsView from './components/NotificationsView';
import AdminDashboardView from './components/admin/AdminDashboardView';
import InviteAcceptModal from './components/InviteAcceptModal';
import ErrorBoundary from './components/ErrorBoundary';
import {
  AccessDeniedScreen,
  AuthErrorScreen,
  AuthLoadingScreen,
  OnboardingRequiredScreen,
  PasswordActivationScreen,
  PendingApprovalScreen,
  type AuthFlowState,
} from './components/AuthStatusScreens';
import { diagAuth } from './utils/authDiagnostics';
import { computeUserInitials, resolveAuthenticatedIdentity } from './utils/userIdentity';
import FloatingNotepad, { loadDemoNotesMap } from './components/FloatingNotepad';
import GlobalSearch from './components/GlobalSearch';
import ThemeToggle from './components/ThemeToggle';
import { clearSearchCache } from './services/searchApi';
import type { SearchAdminSection, SearchDeepLinkTarget } from './types/search';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  deriveEligibleNotifications,
  reconcileNotifications,
} from './utils/notifications';

type NavTab =
  | 'copilot'
  | 'recording'
  | 'students'
  | 'radar'
  | 'analytics'
  | 'blueprint'
  | 'notifications'
  | 'admin';

const DEMO_STORAGE_KEYS = {
  students: 'counseliq_demo_students_v1',
  calls: 'counseliq_demo_calls_v1',
  kb: 'counseliq_demo_kb_v1',
  notifications: 'counseliq_demo_notifications_v1',
  notificationSettings: 'counseliq_demo_notification_settings_v1',
};

const LEGACY_UNSCOPED_KEYS = [
  'counseliq_students_v1',
  'counseliq_calls_v1',
  'counseliq_kb_v1',
  'counseliq_notifications_v1',
  'counseliq_notification_settings_v1',
  'counseliq_student_notes_v1',
];

function clearSensitiveBrowserStorage() {
  try {
    for (const key of LEGACY_UNSCOPED_KEYS) {
      localStorage.removeItem(key);
    }
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k && (k.startsWith('counseliq_note_draft_') || k.startsWith('counseliq_ws_init_'))) {
        sessionStorage.removeItem(k);
      }
    }
    clearUserWorkspaceInitCache();
  } catch {
    // Ignore storage access errors
  }
}

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const NAV_GROUPS: Array<{
  category: string;
  items: Array<{
    id: NavTab;
    label: string;
    breadcrumb: string;
    icon: typeof Headphones;
  }>;
}> = [
  {
    category: 'WORKSPACE',
    items: [
      { id: 'copilot', label: 'Live Co-Pilot', breadcrumb: 'Live Co-Pilot', icon: Headphones },
      { id: 'recording', label: 'Analyze Recording', breadcrumb: 'Recording Analyzer', icon: FileAudio },
    ],
  },
  {
    category: 'STUDENT MANAGEMENT',
    items: [
      { id: 'students', label: 'Student Profiles', breadcrumb: 'Student Profiles & Queue', icon: Users },
      { id: 'radar', label: 'Success Radar', breadcrumb: 'Student Success Radar', icon: ShieldAlert },
    ],
  },
  {
    category: 'INTELLIGENCE',
    items: [
      { id: 'analytics', label: 'Centre Intelligence', breadcrumb: 'Multi-Centre Intelligence', icon: BarChart3 },
      { id: 'blueprint', label: 'FastAPI Blueprint', breadcrumb: '24-Hour FastAPI Blueprint', icon: Code2 },
    ],
  },
  {
    category: 'ACTIVITY',
    items: [
      { id: 'notifications', label: 'Notifications', breadcrumb: 'Notification Centre', icon: Bell },
    ],
  },
];

const ADMIN_NAV_ITEM = {
  id: 'admin' as NavTab,
  label: 'Super Admin',
  breadcrumb: 'Platform Administration',
  icon: ShieldCheck,
};

const ALL_NAV_ITEMS = [...NAV_GROUPS.flatMap((g) => g.items), ADMIN_NAV_ITEM];

function SidebarLiveDot() {
  const { isCallActive } = useLiveCopilot();
  if (!isCallActive) return null;
  return (
    <span
      className="w-2 h-2 rounded-full animate-pulse shrink-0"
      style={{ backgroundColor: 'var(--status-danger-text)' }}
      title="Live Co-Pilot session active"
      aria-label="Live Co-Pilot session active"
    />
  );
}

const VALID_NAV_TABS = new Set<NavTab>([
  'copilot',
  'recording',
  'students',
  'radar',
  'analytics',
  'blueprint',
  'notifications',
  'admin',
]);

export default function App() {
  const [activeTab, setActiveTabState] = useState<NavTab>(() => {
    if (typeof window === 'undefined') return 'copilot';
    if (window.location.pathname.startsWith('/admin')) {
      return 'admin';
    }
    const tabParam = new URLSearchParams(window.location.search).get('tab') as NavTab | null;
    if (tabParam && tabParam !== 'admin' && VALID_NAV_TABS.has(tabParam)) {
      return tabParam;
    }
    return 'copilot';
  });
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('inviteToken');
  });
  const [adminSession, setAdminSession] = useState<AuthSessionInfo | null>(null);
  const [sessionResolved, setSessionResolved] = useState<boolean>(!isFirebaseConfigured);
  const [notepadOpenSignal, setNotepadOpenSignal] = useState(0);
  const [deepLinkState, setDeepLinkState] = useState<{
    seq: number;
    callId?: string;
    notificationId?: string;
    kbCampus?: string;
    adminSection?: SearchAdminSection;
    adminSearchTerm?: string;
    highlightTerm?: string;
  }>({ seq: 0 });

  const pushNavHistory = useCallback((nextTab: NavTab, studentIdOverride?: string) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.pathname = nextTab === 'admin' ? '/admin' : '/';
    if (nextTab === 'admin' || nextTab === 'copilot') {
      url.searchParams.delete('tab');
    } else {
      url.searchParams.set('tab', nextTab);
    }
    if (studentIdOverride) {
      url.searchParams.set('student', studentIdOverride);
    } else {
      url.searchParams.delete('student');
    }
    const nextHref = `${url.pathname}${url.search}`;
    if (`${window.location.pathname}${window.location.search}` !== nextHref) {
      window.history.pushState({ tab: nextTab, studentId: studentIdOverride ?? null }, '', nextHref);
    }
  }, []);

  const setActiveTab = useCallback(
    (nextTab: NavTab) => {
      setActiveTabState(nextTab);
      pushNavHistory(nextTab);
    },
    [pushNavHistory]
  );

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname.startsWith('/admin')) {
        setActiveTabState('admin');
        return;
      }
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab') as NavTab | null;
      const studentParam = params.get('student');
      if (studentParam) {
        setSelectedStudentId(studentParam);
      }
      if (tabParam && tabParam !== 'admin' && VALID_NAV_TABS.has(tabParam)) {
        setActiveTabState(tabParam);
      } else {
        setActiveTabState('copilot');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Lock body scrolling and support Escape when the mobile/tablet drawer is open
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen]);

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isFirebaseConfigured);
  const [authFlowState, setAuthFlowState] = useState<AuthFlowState>(() =>
    isFirebaseConfigured ? 'initializing' : 'unauthenticated'
  );
  const [authStatusMessage, setAuthStatusMessage] = useState<string | null>(null);
  const [useLocalDemo, setUseLocalDemo] = useState<boolean>(false);
  const [demoSession, setDemoSession] = useState<DemoSessionInfo | null>(() =>
    loadStoredDemoSession()
  );
  const [demoSwitching, setDemoSwitching] = useState<boolean>(false);
  const [centers, setCenters] = useState<CenterRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [staffDirectory, setStaffDirectory] = useState<StaffDirectoryMember[]>([]);
  const [staffLoading, setStaffLoading] = useState<boolean>(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [activeCenterId, setActiveCenterId] = useState<string>('all');
  const [authTransitioning, setAuthTransitioning] = useState<boolean>(false);
  const [workspaceInitRetryTick, setWorkspaceInitRetryTick] = useState<number>(0);
  const wasOnAuthScreenRef = useRef<boolean>(false);
  const activeUidRef = useRef<string | null>(null);
  const dashboardRef = useRef<HTMLDivElement | null>(null);
  const [dbInitialized, setDbInitialized] = useState<boolean>(false);
  const [workspaceLoaded, setWorkspaceLoaded] = useState<boolean>(false);
  const [notificationsLoaded, setNotificationsLoaded] = useState<boolean>(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [studentCallsLoading, setStudentCallsLoading] = useState<boolean>(false);
  const studentCallsCacheRef = useRef<Map<string, CallRecord[]>>(new Map());
  const sharedStudentsRef = useRef<StudentProfile[]>([]);
  const sharedCallsRef = useRef<CallRecord[]>([]);

  // When Firebase is configured, never hydrate sensitive student/call PII from localStorage
  const [students, setStudents] = useState<StudentProfile[]>(() =>
    isFirebaseConfigured ? [] : loadStored(DEMO_STORAGE_KEYS.students, INITIAL_STUDENTS)
  );
  const [calls, setCalls] = useState<CallRecord[]>(() =>
    isFirebaseConfigured ? [] : loadStored(DEMO_STORAGE_KEYS.calls, INITIAL_CALLS)
  );
  const [knowledgeBase, setKnowledgeBase] = useState<KnowledgeBaseItem[]>(() =>
    isFirebaseConfigured ? [] : loadStored(DEMO_STORAGE_KEYS.kb, INITIAL_KNOWLEDGE_BASE)
  );
  const [storedNotifications, setStoredNotifications] = useState<AppNotification[]>(() =>
    isFirebaseConfigured ? [] : loadStored(DEMO_STORAGE_KEYS.notifications, [])
  );
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(() =>
    isFirebaseConfigured
      ? DEFAULT_NOTIFICATION_SETTINGS
      : loadStored(DEMO_STORAGE_KEYS.notificationSettings, DEFAULT_NOTIFICATION_SETTINGS)
  );
  const [notificationTick, setNotificationTick] = useState<number>(() => Date.now());

  const [selectedStudentId, setSelectedStudentId] = useState<string>(() =>
    isFirebaseConfigured ? '' : INITIAL_STUDENTS[0].id
  );
  const [activeCounselorName, setActiveCounselorName] = useState<string>(() =>
    isFirebaseConfigured ? '' : COUNSELORS[0].name
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const profileIdentity = useMemo(() => {
    if (demoSession) {
      return {
        displayName: demoSession.persona.displayName,
        email: demoSession.persona.email,
        initials: demoSession.persona.initials,
        subtitle: `${demoSession.persona.label} · ${demoSession.persona.centerSummary}`,
        isLoading: false,
      };
    }
    return resolveAuthenticatedIdentity({
      firebaseUser: authUser,
      sessionInfo: adminSession,
      sessionResolved,
      authLoading,
    });
  }, [demoSession, authUser, adminSession, sessionResolved, authLoading]);

  const resolvedCounselorName = demoSession
    ? demoSession.persona.displayName
    : authUser
      ? profileIdentity.displayName
      : activeCounselorName || COUNSELORS[0].name;

  const currentRole: PlatformRole = demoSession
    ? demoSession.persona.role
    : adminSession?.role ?? 'counselor';

  const currentPermissions = useMemo(
    () => (demoSession ? demoSession.persona.permissions : adminSession?.permissions ?? []),
    [demoSession, adminSession]
  );

  const canAssignTasks =
    currentRole === 'super_admin' ||
    currentRole === 'admin' ||
    currentRole === 'lead' ||
    currentPermissions.includes('tasks.assign');

  const canManageTasks = currentRole !== 'viewer';

  const demoCounselor = useMemo(() => {
    const found = COUNSELORS.find((c) => c.name === activeCounselorName);
    if (found) return found;
    if (activeCounselorName.trim()) {
      return {
        name: activeCounselorName,
        initials: computeUserInitials(activeCounselorName),
        role: 'Admissions Counselor',
        campus: 'Pune' as const,
        avatarBg:
          'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]',
      };
    }
    return COUNSELORS[0];
  }, [activeCounselorName]);

  const clearWorkspaceState = useCallback(() => {
    setStudents([]);
    setCalls([]);
    setCenters([]);
    setTasks([]);
    setStaffDirectory([]);
    setStaffLoading(false);
    setStaffError(null);
    setActiveCenterId('all');
    setKnowledgeBase([]);
    setStoredNotifications([]);
    setNotificationSettings(DEFAULT_NOTIFICATION_SETTINGS);
    setSelectedStudentId('');
    setActiveCounselorName(isFirebaseConfigured ? '' : COUNSELORS[0].name);
    setDbInitialized(false);
    setWorkspaceLoaded(false);
    setNotificationsLoaded(false);
    setAdminSession(null);
    setAuthStatusMessage(null);
    setSessionResolved(!isFirebaseConfigured);
    setDbError(null);
    setStudentCallsLoading(false);
    studentCallsCacheRef.current.clear();
    sharedStudentsRef.current = [];
    sharedCallsRef.current = [];
    setDeepLinkState({ seq: 0 });
    setActiveTabState((prev) => (prev === 'admin' ? 'copilot' : prev));
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
      window.history.replaceState({}, '', '/');
    }
    clearSearchCache();
    clearSensitiveBrowserStorage();
  }, []);

  useEffect(() => {
    if (isFirebaseConfigured) {
      clearSensitiveBrowserStorage();
    }
  }, []);

  useEffect(() => {
    diagAuth('auth_init', { firebaseConfigured: isFirebaseConfigured });
    if (!isFirebaseConfigured || !auth) {
      setAuthLoading(false);
      setAuthFlowState('unauthenticated');
      return;
    }
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      const prevUid = activeUidRef.current;
      const nextUid = firebaseUser?.uid ?? null;
      activeUidRef.current = nextUid;
      diagAuth('auth_state_changed', {
        authenticated: Boolean(firebaseUser),
        uid: nextUid,
        accountSwitched: Boolean(prevUid && nextUid && prevUid !== nextUid),
      });

      setAuthUser(firebaseUser);
      setAuthLoading(false);

      if (!firebaseUser) {
        setAuthFlowState('unauthenticated');
        clearWorkspaceState();
        return;
      }

      if (prevUid && prevUid !== nextUid) {
        clearWorkspaceState();
      }
      setAuthFlowState('loading_profile');
      setAuthStatusMessage(null);
      setActiveCounselorName(firebaseUser.displayName?.trim() || firebaseUser.email?.trim() || '');
    });
    return () => unsub();
  }, [clearWorkspaceState]);

  useEffect(() => {
    if (!authLoading && !authUser && (!useLocalDemo || isFirebaseConfigured)) {
      wasOnAuthScreenRef.current = true;
    }
  }, [authLoading, authUser, useLocalDemo]);

  useEffect(() => {
    if (!authUser) {
      setAuthTransitioning(false);
      return;
    }
    if (!wasOnAuthScreenRef.current) return;
    wasOnAuthScreenRef.current = false;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) return;

    setAuthTransitioning(true);
    const timer = window.setTimeout(() => {
      setAuthTransitioning(false);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [authUser]);

  useEffect(() => {
    if (!demoSession) return;
    let cancelled = false;

    const loadDemo = async () => {
      setDbError(null);
      setWorkspaceLoaded(false);
      try {
        const ws = await fetchDemoWorkspace(demoSession.token);
        if (cancelled) return;
        setCenters(ws.centers);
        setStudents(ws.students);
        setCalls(ws.calls);
        setTasks(ws.tasks);
        setStaffDirectory(
          ws.counselors.map((c) => ({
            uid: c.uid,
            name: c.name,
            email: c.email,
            role: c.role,
            centerIds: c.centerIds,
            designation: c.designation,
            teamLeadUid: c.teamLeadUid ?? null,
            teamLeadName: c.teamLeadName ?? null,
            status: 'active',
          }))
        );
        setStaffLoading(false);
        setStaffError(null);
        setKnowledgeBase(ws.knowledgeBase);
        setStoredNotifications(ws.notifications);
        setSelectedStudentId((prev) =>
          ws.students.some((s) => s.id === prev) ? prev : ws.students[0]?.id ?? ''
        );
        setActiveCenterId((prev) => {
          if (ws.centers.length === 1) return ws.centers[0].id;
          return prev !== 'all' && ws.centers.some((c) => c.id === prev) ? prev : 'all';
        });
        setWorkspaceLoaded(true);
        setNotificationsLoaded(true);
        setAuthFlowState('authorized');
      } catch (err) {
        if (cancelled) return;
        clearDemoSession();
        setDemoSession(null);
        setDbError(null);
        setToastMessage(
          err instanceof Error ? err.message : 'Visitor demo session expired.'
        );
      }
    };

    void loadDemo();
    return () => {
      cancelled = true;
    };
  }, [demoSession]);

  useEffect(() => {
    if (demoSession || !isFirebaseConfigured || !authUser || authFlowState !== 'authorized') return;

    let unsubWorkspace: (() => void) | null = null;
    let unsubNotifications: (() => void) | null = null;
    let unsubNotifSettings: (() => void) | null = null;
    let cancelled = false;
    const expectedUid = authUser.uid;
    const isCurrentSession = () => !cancelled && activeUidRef.current === expectedUid;

    const initAndSubscribe = async () => {
      try {
        setDbError(null);
        setWorkspaceLoaded(false);
        setNotificationsLoaded(false);
        diagAuth('profile_lookup', { uid: expectedUid, step: 'firestore_workspace_init' });
        await initializeUserDatabase(authUser).catch(() => {});
        if (!isCurrentSession()) return;
        setDbInitialized(true);
        setStaffLoading(true);
        setStaffError(null);

        const [centersRes, leadsRes, tasksRes, staffRes] = await Promise.allSettled([
          fetchAuthorizedCenters(),
          fetchAuthorizedLeadsAndCalls(),
          fetchAuthorizedTasks(),
          fetchStaffDirectory(),
        ]);

        if (centersRes.status === 'fulfilled' && isCurrentSession()) {
          const nextCenters = Array.isArray(centersRes.value) ? centersRes.value : [];
          setCenters(nextCenters);
          setActiveCenterId((prev) => {
            if (nextCenters.length === 1) return nextCenters[0].id;
            return prev !== 'all' && nextCenters.some((c) => c.id === prev) ? prev : 'all';
          });
        } else if (centersRes.status === 'rejected' && isCurrentSession()) {
          setCenters([]);
          setDbError(
            centersRes.reason instanceof Error
              ? centersRes.reason.message
              : 'Unable to load authorized centers from backend.'
          );
        }
        if (leadsRes.status === 'fulfilled' && isCurrentSession()) {
          const nextStudents = Array.isArray(leadsRes.value?.students) ? leadsRes.value.students : [];
          const nextCalls = Array.isArray(leadsRes.value?.calls) ? leadsRes.value.calls : [];
          sharedStudentsRef.current = nextStudents;
          sharedCallsRef.current = nextCalls;
          setStudents(nextStudents);
          setCalls(nextCalls);
          setSelectedStudentId((prev) =>
            nextStudents.some((s) => s.id === prev) ? prev : nextStudents[0]?.id ?? ''
          );
          setWorkspaceLoaded(true);
        } else if (leadsRes.status === 'rejected' && isCurrentSession()) {
          setDbError(
            leadsRes.reason instanceof Error
              ? leadsRes.reason.message
              : 'Unable to load authorized center students and calls from backend.'
          );
        }
        if (tasksRes.status === 'fulfilled' && isCurrentSession()) {
          setTasks(tasksRes.value);
        }
        if (isCurrentSession()) {
          setStaffLoading(false);
          if (staffRes.status === 'fulfilled') {
            setStaffDirectory(staffRes.value);
            setStaffError(null);
          } else {
            setStaffDirectory([]);
            setStaffError(
              staffRes.reason instanceof Error
                ? staffRes.reason.message
                : 'Unable to load active staff users from database.'
            );
          }
        }

        let kbReady = false;
        const markWorkspaceReady = () => {
          if (kbReady && isCurrentSession()) {
            setWorkspaceLoaded(true);
          }
        };

        // In authenticated production mode, students and calls are loaded exclusively
        // from authorized backend center endpoints (/api/leads), never merged from client subcollections.
        unsubWorkspace = subscribeToUserKnowledgeBaseInDb(
          expectedUid,
          (rows) => {
            if (!isCurrentSession()) return;
            kbReady = true;
            setKnowledgeBase(rows);
            markWorkspaceReady();
          },
          (err) => {
            if (isCurrentSession()) setDbError(`Workspace read: ${err.message}`);
          }
        );

        unsubNotifications = subscribeToNotificationsInDb(
          expectedUid,
          (rows) => {
            if (!isCurrentSession()) return;
            setStoredNotifications(rows);
            setNotificationsLoaded(true);
          },
          (err) => {
            if (isCurrentSession()) setDbError(`Notifications read: ${err.message}`);
          }
        );

        unsubNotifSettings = subscribeToNotificationSettingsInDb(
          expectedUid,
          (remoteSettings) => {
            if (isCurrentSession()) setNotificationSettings(remoteSettings);
          },
          (err) => {
            if (isCurrentSession()) setDbError(`Notification settings read: ${err.message}`);
          }
        );
      } catch (err) {
        if (isCurrentSession()) {
          setDbError(
            `Workspace init: ${err instanceof Error ? err.message : 'Failed to initialize Cloud Firestore.'}`
          );
        }
      }
    };

    void initAndSubscribe();

    return () => {
      cancelled = true;
      unsubWorkspace?.();
      unsubNotifications?.();
      unsubNotifSettings?.();
    };
  }, [authUser, authFlowState, demoSession, workspaceInitRetryTick]);

  const refreshAdminSession = useCallback(async () => {
    if (!authUser || !isFirebaseConfigured) {
      setAdminSession(null);
      setSessionResolved(true);
      setAuthFlowState(useLocalDemo ? 'authorized' : 'unauthenticated');
      return;
    }
    const expectedUid = authUser.uid;
    setAuthFlowState((prev) => (prev === 'authorized' ? 'authorized' : 'loading_profile'));
    setAuthStatusMessage(null);

    try {
      diagAuth('profile_lookup', { uid: expectedUid, step: 'backend_session_bootstrap' });
      const info = await fetchAuthSession();
      if (activeUidRef.current !== expectedUid) return;

      setAdminSession(info);
      diagAuth('role_resolved', {
        uid: info.uid,
        role: info.role,
        authState: info.authState ?? 'authorized',
        profileExisted: Boolean(info.profileExisted),
      });
      diagAuth('institution_verified', { institutionId: info.institutionId });

      if (info.profileExisted === false) {
        diagAuth('first_login_init', { uid: info.uid, role: info.role });
      }

      if (info.authState === 'password_change_required') {
        setAuthStatusMessage(info.statusMessage ?? null);
        setAuthFlowState('password_change_required');
      } else if (info.authState === 'pending_approval') {
        setAuthStatusMessage(info.statusMessage ?? null);
        setAuthFlowState('pending_approval');
      } else if (info.authState === 'onboarding_required') {
        setAuthStatusMessage(info.statusMessage ?? null);
        setAuthFlowState('onboarding_required');
      } else if (info.authState === 'access_denied') {
        setAuthStatusMessage(info.statusMessage ?? null);
        setAuthFlowState('access_denied');
      } else {
        setAuthFlowState('authorized');
      }
    } catch (err) {
      if (activeUidRef.current !== expectedUid) return;
      if (err instanceof AdminApiError) {
        diagAuth('api_auth_failure', {
          status: err.status,
          code: err.code ?? 'UNKNOWN',
        });
        if (err.status === 403 && err.code === 'ACCOUNT_DISABLED') {
          setAuthStatusMessage(err.message);
          setAuthFlowState('access_denied');
          setToastMessage('Your account has been disabled by an administrator.');
          if (auth) void signOut(auth);
          return;
        }
        if (err.status === 403) {
          setAuthStatusMessage(err.message);
          setAuthFlowState('access_denied');
          return;
        }
        if (err.status === 401) {
          setAuthStatusMessage(err.message);
          setAuthFlowState('unauthenticated');
          if (auth) void signOut(auth);
          return;
        }
      }
      setAdminSession(null);
      setAuthStatusMessage(
        err instanceof Error
          ? err.message
          : 'Unable to verify your workspace session right now. Please retry.'
      );
      setAuthFlowState('error');
    } finally {
      if (activeUidRef.current === expectedUid) {
        setSessionResolved(true);
      }
    }
  }, [authUser, useLocalDemo]);

  useEffect(() => {
    if (!authUser || !isFirebaseConfigured) {
      setAdminSession(null);
      setSessionResolved(true);
      if (!authLoading) {
        setAuthFlowState(useLocalDemo && !isFirebaseConfigured ? 'authorized' : 'unauthenticated');
      }
      return;
    }
    setSessionResolved(false);
    void refreshAdminSession();
  }, [authUser, authLoading, useLocalDemo, refreshAdminSession]);

  // Persist to localStorage ONLY in offline demo mode (when Firebase Auth is not configured)
  useEffect(() => {
    if (isFirebaseConfigured) return;
    try {
      localStorage.setItem(DEMO_STORAGE_KEYS.students, JSON.stringify(students));
    } catch {
      // Ignore storage quota errors
    }
  }, [students]);

  useEffect(() => {
    if (isFirebaseConfigured) return;
    try {
      localStorage.setItem(DEMO_STORAGE_KEYS.calls, JSON.stringify(calls));
    } catch {
      // Ignore storage quota errors
    }
  }, [calls]);

  useEffect(() => {
    if (isFirebaseConfigured) return;
    try {
      localStorage.setItem(DEMO_STORAGE_KEYS.kb, JSON.stringify(knowledgeBase));
    } catch {
      // Ignore storage quota errors
    }
  }, [knowledgeBase]);

  useEffect(() => {
    if (isFirebaseConfigured) return;
    try {
      localStorage.setItem(DEMO_STORAGE_KEYS.notifications, JSON.stringify(storedNotifications));
    } catch {
      // Ignore storage quota errors
    }
  }, [storedNotifications]);

  useEffect(() => {
    if (isFirebaseConfigured) return;
    try {
      localStorage.setItem(DEMO_STORAGE_KEYS.notificationSettings, JSON.stringify(notificationSettings));
    } catch {
      // Ignore storage quota errors
    }
  }, [notificationSettings]);

  // Refresh notification eligibility every 5 minutes only while tab is active (prevents idle write/tick churn)
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        setNotificationTick(Date.now());
      }
    }, 5 * 60_000);
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        setNotificationTick((prev) => (Date.now() - prev >= 60_000 ? Date.now() : prev));
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const currentActorId = demoSession
    ? `demo:${demoSession.persona.key}`
    : authUser?.uid ?? 'local-demo';

  // Enforce strict per-student call isolation: reject empty/mismatched studentIds
  // and prevent legacy seeded demo calls (CALL-501..504) from attaching to non-seed leads.
  const isolatedCalls = useMemo(() => {
    const studentsById = new Map(students.map((s) => [s.id, s]));
    return calls.filter((c) => {
      if (!c.studentId) return false;
      const owner = studentsById.get(c.studentId);
      if (isMismatchedLegacySeedCall(c, owner)) return false;
      return true;
    });
  }, [calls, students]);

  // Refresh calls for the currently selected student in Firebase mode with request cancellation & student-ID cache
  useEffect(() => {
    if (demoSession || !isFirebaseConfigured || !authUser || authFlowState !== 'authorized' || !workspaceLoaded) {
      return;
    }
    if (!selectedStudentId) return;

    const cachedForStudent = studentCallsCacheRef.current.get(selectedStudentId);
    if (cachedForStudent) {
      setStudentCallsLoading(false);
      return;
    }

    const expectedUid = authUser.uid;
    const expectedStudentId = selectedStudentId;
    const controller = new AbortController();
    setStudentCallsLoading(true);

    void fetchStudentCalls(expectedStudentId, controller.signal)
      .then(({ calls: studentCalls }) => {
        if (controller.signal.aborted || activeUidRef.current !== expectedUid) return;
        const verified = studentCalls.filter((c) => c.studentId === expectedStudentId);
        studentCallsCacheRef.current.set(expectedStudentId, verified);
        setCalls((prev) => {
          const otherStudents = prev.filter((c) => c.studentId !== expectedStudentId);
          const mergedById = new Map<string, CallRecord>();
          for (const c of prev) {
            if (c.studentId === expectedStudentId) {
              mergedById.set(c.id, c);
            }
          }
          for (const c of verified) {
            mergedById.set(c.id, c);
          }
          return [...Array.from(mergedById.values()), ...otherStudents].sort((a, b) =>
            String(b.date ?? '').localeCompare(String(a.date ?? ''))
          );
        });
      })
      .catch(() => {
        // Ignore aborts / transient errors cleanly without overwriting other students' state
      })
      .finally(() => {
        if (!controller.signal.aborted && activeUidRef.current === expectedUid) {
          setStudentCallsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [demoSession, authUser, authFlowState, workspaceLoaded, selectedStudentId]);

  const { activeNotifications, notificationUpserts, notificationResolveIds } = useMemo(() => {
    const derived = deriveEligibleNotifications({
      students,
      calls: isolatedCalls,
      knowledgeBase,
      tasks,
      settings: notificationSettings,
      userId: currentActorId,
      now: new Date(notificationTick),
    });
    const scopedStored = storedNotifications.filter((n) => n.userId === currentActorId);
    const reconciled = reconcileNotifications(derived, scopedStored);
    return {
      activeNotifications: reconciled.active,
      notificationUpserts: reconciled.upserts,
      notificationResolveIds: reconciled.resolveIds,
    };
  }, [students, isolatedCalls, knowledgeBase, tasks, notificationSettings, currentActorId, notificationTick, storedNotifications]);

  // Sync only genuine diffs back to storage / Firestore (prevents duplicate creation & loops)
  useEffect(() => {
    if (demoSession) return;
    if (authUser && (!dbInitialized || !workspaceLoaded || !notificationsLoaded)) return;
    if (notificationUpserts.length === 0 && notificationResolveIds.length === 0) return;

    setStoredNotifications((prev) => {
      const otherUsers = prev.filter((n) => n.userId !== currentActorId);
      const currentMap = new Map(
        prev.filter((n) => n.userId === currentActorId).map((n) => [n.notificationId, n])
      );
      for (const item of notificationUpserts) {
        currentMap.set(item.notificationId, item);
      }
      for (const id of notificationResolveIds) {
        const existing = currentMap.get(id);
        if (existing) {
          currentMap.set(id, { ...existing, status: 'resolved' });
        }
      }
      return [...otherUsers, ...Array.from(currentMap.values())];
    });

    if (authUser) {
      void syncNotificationsInDb(authUser.uid, notificationUpserts, notificationResolveIds).catch(
        (err) => {
          setDbError(`Notifications sync: ${err instanceof Error ? err.message : 'Failed to sync notifications.'}`);
        }
      );
    }
  }, [authUser, dbInitialized, workspaceLoaded, notificationsLoaded, currentActorId, notificationUpserts, notificationResolveIds]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(null), 3200);
  };

  const handleSignOut = async () => {
    if (!auth) return;
    try {
      diagAuth('sign_out', { uid: authUser?.uid ?? null });
      activeUidRef.current = null;
      setAuthFlowState('unauthenticated');
      clearWorkspaceState();
      await signOut(auth);
      showToast('Signed out of CounselIQ.');
    } catch {
      showToast('Unable to sign out right now.');
    }
  };

  const handleSaveCallAnalysis = (params: {
    studentId: string;
    transcript: string;
    durationSec: number;
    source: 'Live Co-Pilot' | 'Uploaded Recording';
    analysis: CallAnalysisResult;
    checklistCoveredCount: number;
  }) => {
    const targetStudent = students.find((s) => s.id === params.studentId);
    if (!targetStudent) return;

    const now = new Date();
    const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;

    const clampStr = (val: string | undefined, max: number, fallback = '') => {
      const s = (val ?? fallback).trim();
      return s.length > max ? s.slice(0, max) : s;
    };
    const normalizeTemp = (val: string): CallAnalysisResult['leadTemperature'] => {
      const lower = (val || '').toLowerCase();
      if (lower.includes('hot')) return 'Hot';
      if (lower.includes('cold')) return 'Cold';
      return 'Warm';
    };
    const normalizeStudentSent = (val: string): CallAnalysisResult['studentSentiment'] => {
      const lower = (val || '').toLowerCase();
      if (lower.includes('pos')) return 'Positive';
      if (lower.includes('hes')) return 'Hesitant';
      if (lower.includes('con')) return 'Concerned';
      return 'Neutral';
    };
    const normalizeParentSent = (val: string): CallAnalysisResult['parentSentiment'] => {
      const lower = (val || '').toLowerCase();
      if (lower.includes('not')) return 'Not Present';
      if (lower.includes('pos')) return 'Positive';
      if (lower.includes('hes')) return 'Hesitant';
      if (lower.includes('con')) return 'Concerned';
      return 'Neutral';
    };

    const safeTemp = normalizeTemp(params.analysis.leadTemperature);
    const safeStudentSent = normalizeStudentSent(params.analysis.studentSentiment);
    const safeParentSent = normalizeParentSent(params.analysis.parentSentiment);
    const safeCounselor = clampStr(activeCounselorName, 120, 'Admissions Counselor') || 'Admissions Counselor';
    const safeLang = clampStr(params.analysis.detectedLanguage, 100, 'English') || 'English';
    const safeRationale = clampStr(params.analysis.leadRationale, 1000);
    const safeAtRiskReason = clampStr(params.analysis.atRiskReason, 1000);
    const safeBestTime = clampStr(params.analysis.followupRecommendations.bestTimeToCall, 200, targetStudent.nextFollowUp);

    const newCall: CallRecord = {
      id: `CALL-${Date.now()}`,
      studentId: targetStudent.id,
      counselorName: safeCounselor,
      campus: targetStudent.campus,
      date: dateStamp,
      durationSec: Math.min(86400, Math.max(0, Math.round(params.durationSec))),
      source: params.source,
      transcript: clampStr(params.transcript, 100000),
      detectedLanguage: safeLang,
      summaryBullets: params.analysis.summaryBullets.slice(0, 20),
      studentInterests: params.analysis.studentInterests.slice(0, 30),
      concernsAndObjections: params.analysis.concernsAndObjections.slice(0, 30),
      pendingQueries: params.analysis.pendingQueries.slice(0, 30),
      commitments: params.analysis.commitmentsMade.slice(0, 50).map((cm, idx) => ({
        id: `CMT-${Date.now()}-${idx}`,
        owner: cm.owner,
        promise: cm.promise,
        deadline: cm.deadline,
        status: 'Pending',
        createdAt: dateStamp,
      })),
      leadTemperature: safeTemp,
      leadRationale: safeRationale,
      studentSentiment: safeStudentSent,
      parentSentiment: safeParentSent,
      talkToListenRatio: Math.min(100, Math.max(0, Math.round(params.analysis.talkToListenRatio))),
      empathyScore: Math.min(100, Math.max(0, Math.round(params.analysis.empathyScore))),
      checklistCoveredCount: Math.min(50, Math.max(0, params.checklistCoveredCount)),
      checklistTotalCount: Math.max(1, MANDATORY_CHECKLIST.length),
      followupRecommendations: {
        bestTimeToCall: clampStr(params.analysis.followupRecommendations.bestTimeToCall, 300),
        openingTalkingPoints: params.analysis.followupRecommendations.openingTalkingPoints.slice(0, 20),
        avoidMentioning: params.analysis.followupRecommendations.avoidMentioning.slice(0, 20),
      },
      whatsappDraft: clampStr(params.analysis.whatsappDraft, 4000),
      emailDraft: {
        subject: clampStr(params.analysis.emailDraft.subject, 300),
        body: clampStr(params.analysis.emailDraft.body, 10000),
      },
      atRiskFlag: Boolean(params.analysis.atRiskFlag),
      atRiskReason: safeAtRiskReason,
    };

    const updatedStudent: StudentProfile = {
      ...targetStudent,
      leadStatus: safeTemp,
      leadRationale: safeRationale,
      preferredLanguage: clampStr(safeLang, 80, targetStudent.preferredLanguage) || targetStudent.preferredLanguage,
      studentSentiment: safeStudentSent,
      parentSentiment: safeParentSent,
      preCallBrief: clampStr(params.analysis.summaryBullets.slice(0, 2).join(' '), 3000),
      doNotPitch:
        params.analysis.followupRecommendations.avoidMentioning.length > 0
          ? params.analysis.followupRecommendations.avoidMentioning.slice(0, 25)
          : targetStudent.doNotPitch,
      nextFollowUp: safeBestTime,
      atRiskFlag: Boolean(params.analysis.atRiskFlag),
      atRiskReason: safeAtRiskReason,
    };

    setCalls((prev) => [newCall, ...prev]);
    studentCallsCacheRef.current.delete(targetStudent.id);

    // Sync latest intelligence directly onto the Student Profile
    setStudents((prev) =>
      prev.map((st) => (st.id === targetStudent.id ? updatedStudent : st))
    );

    if (authUser && !demoSession) {
      void createCenterCallRecord({
        id: newCall.id,
        studentId: targetStudent.id,
        date: newCall.date,
        durationSec: newCall.durationSec,
        source: newCall.source,
        transcript: newCall.transcript,
        detectedLanguage: newCall.detectedLanguage,
        summaryBullets: newCall.summaryBullets,
        studentInterests: newCall.studentInterests,
        concernsAndObjections: newCall.concernsAndObjections,
        pendingQueries: newCall.pendingQueries,
        commitments: newCall.commitments,
        leadTemperature: newCall.leadTemperature,
        leadRationale: newCall.leadRationale,
        studentSentiment: newCall.studentSentiment,
        parentSentiment: newCall.parentSentiment,
        talkToListenRatio: newCall.talkToListenRatio,
        empathyScore: newCall.empathyScore,
        checklistCoveredCount: newCall.checklistCoveredCount,
        checklistTotalCount: newCall.checklistTotalCount,
        followupRecommendations: newCall.followupRecommendations,
        whatsappDraft: newCall.whatsappDraft,
        emailDraft: newCall.emailDraft,
        atRiskFlag: newCall.atRiskFlag,
        atRiskReason: newCall.atRiskReason,
      })
        .then(({ call: persistedCall, student: persistedStudent }) => {
          setCalls((prev) => [
            persistedCall,
            ...prev.filter((c) => c.id !== newCall.id && c.id !== persistedCall.id),
          ]);
          setStudents((prev) =>
            prev.map((st) => (st.id === persistedStudent.id ? persistedStudent : st))
          );
        })
        .catch(() => {
          void saveCallAnalysisToDb(authUser.uid, newCall, updatedStudent).catch((err) => {
            setDbError(err instanceof Error ? err.message : 'Failed to sync call analysis to Firestore.');
          });
        });
    }

    showToast(`Saved structured call remarks to ${targetStudent.name}'s profile.`);
  };

  const handleToggleCommitmentStatus = (callId: string, commitmentId: string) => {
    let updatedCommitments: CallRecord['commitments'] | null = null;
    setCalls((prev) =>
      prev.map((call) => {
        if (call.id !== callId) return call;
        updatedCommitments = call.commitments.map((cm) => {
          if (cm.id !== commitmentId) return cm;
          return {
            ...cm,
            status: cm.status === 'Completed' ? 'Pending' : 'Completed',
          };
        });
        return {
          ...call,
          commitments: updatedCommitments,
        };
      })
    );

    if (authUser && !demoSession && updatedCommitments) {
      void updateCallCommitmentsRecord(callId, updatedCommitments).catch(() => {
        void updateCallCommitmentsInDb(authUser.uid, callId, updatedCommitments!).catch((err) => {
          setDbError(err instanceof Error ? err.message : 'Failed to update commitment in Firestore.');
        });
      });
    }
  };

  const handleAddKnowledgeItem = (item: Omit<KnowledgeBaseItem, 'id' | 'updatedAt'>) => {
    const today = new Date().toISOString().slice(0, 10);
    const nextId = `KB-${String(knowledgeBase.length + 1).padStart(2, '0')}`;
    const newItem: KnowledgeBaseItem = { ...item, id: nextId, updatedAt: today };
    setKnowledgeBase((prev) => [newItem, ...prev]);
    if (authUser) {
      void saveKnowledgeItemToDb(authUser.uid, newItem).catch((err) => {
        setDbError(err instanceof Error ? err.message : 'Failed to save knowledge item to Firestore.');
      });
    }
    showToast(`Added "${item.title}" to the Live Co-Pilot Knowledge Base.`);
  };

  const reloadStaffDirectory = useCallback(async () => {
    if (demoSession || !authUser) return;
    setStaffLoading(true);
    setStaffError(null);
    try {
      const staff = await fetchStaffDirectory();
      setStaffDirectory(staff);
    } catch (err) {
      setStaffError(
        err instanceof Error ? err.message : 'Unable to load active staff users from database.'
      );
    } finally {
      setStaffLoading(false);
    }
  }, [demoSession, authUser]);

  const handleAddStudent = async (
    studentData: Omit<StudentProfile, 'id'> & { clientLeadId?: string }
  ): Promise<void> => {
    const { clientLeadId, ...restData } = studentData;
    if (demoSession) {
      const created = await createDemoLead(demoSession.token, {
        name: restData.name,
        preferredCourse: restData.preferredCourse,
        centerId: restData.centerId || campusToCenterId(restData.campus),
        phone: restData.phone,
        leadStatus: restData.leadStatus,
        assignedCounselorUid: restData.assignedCounselorUid,
        parentName: restData.parentName,
        email: restData.email,
        preferredLanguage: restData.preferredLanguage,
        nextFollowUp: restData.nextFollowUp,
        preCallBrief: restData.preCallBrief,
        applicationDeadline: restData.applicationDeadline,
        profileCategory: restData.profileCategory,
      });
      setStudents((prev) => [created, ...prev]);
      setSelectedStudentId(created.id);
      showToast(`Demo lead "${created.name}" created in sandbox session.`);
      return;
    }

    if (authUser) {
      const stableLeadId = clientLeadId?.trim() || generateUniqueStudentId();
      const persisted = await createCenterLeadRecord({
        id: stableLeadId,
        name: restData.name,
        parentName: restData.parentName,
        preferredCourse: restData.preferredCourse,
        campus: restData.campus,
        centerId: restData.centerId || campusToCenterId(restData.campus),
        leadStatus: restData.leadStatus,
        phone: restData.phone,
        email: restData.email,
        preferredLanguage: restData.preferredLanguage,
        assignedCounselorUid: restData.assignedCounselorUid,
        assignedCounselor: restData.assignedCounselor,
        nextFollowUp: restData.nextFollowUp,
        preCallBrief: restData.preCallBrief.trim(),
        applicationDeadline: restData.applicationDeadline,
        profileCategory: restData.profileCategory === 'existing' ? 'existing' : 'lead',
      });
      sharedStudentsRef.current = [
        persisted,
        ...sharedStudentsRef.current.filter((s) => s.id !== persisted.id),
      ];
      setStudents((prev) => [persisted, ...prev.filter((s) => s.id !== persisted.id)]);
      setSelectedStudentId(persisted.id);
      const label = persisted.profileCategory === 'lead' ? 'new enquiry/lead' : 'existing student';
      showToast(`Saved ${persisted.name} as ${label} to Firestore.`);
      return;
    }

    const newStudent: StudentProfile = {
      ...restData,
      id: clientLeadId?.trim() || generateUniqueStudentId(),
      preCallBrief: restData.preCallBrief.trim(),
      centerId: restData.centerId || campusToCenterId(restData.campus),
    };
    setStudents((prev) => [newStudent, ...prev]);
    setSelectedStudentId(newStudent.id);
    const label = newStudent.profileCategory === 'lead' ? 'new enquiry/lead' : 'existing student';
    showToast(`Added ${newStudent.name} as ${label}.`);
  };

  const handleUpdateStudentAction = async (
    studentId: string,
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
  ) => {
    if (demoSession) {
      const updated = await updateDemoLead(demoSession.token, studentId, patch);
      setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      showToast(`Updated ${updated.name}.`);
      return;
    }
    if (authUser) {
      const updated = await updateCenterLeadRecord(studentId, patch);
      sharedStudentsRef.current = sharedStudentsRef.current.map((s) =>
        s.id === updated.id ? updated : s
      );
      setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      showToast(`Updated ${updated.name} (Assigned to ${updated.assignedCounselor}).`);
      return;
    }
    setStudents((prev) =>
      prev.map((s) => (s.id === studentId ? { ...s, ...patch } : s))
    );
    showToast('Updated offline demo student.');
  };

  const handleStartVisitorDemo = async (persona: DemoPersonaKey) => {
    setDemoSwitching(true);
    try {
      clearWorkspaceState();
      const session = await startDemoSession(persona);
      setDemoSession(session);
      setActiveTabState('copilot');
      showToast(`Visitor Demo Mode started as ${session.persona.displayName} (${session.persona.label}).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to start Visitor Demo Mode.');
      throw err;
    } finally {
      setDemoSwitching(false);
    }
  };

  const handleExitDemoMode = () => {
    clearDemoSession();
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && (k.startsWith('counseliq_copilot_') || k.startsWith('counseliq_note_draft_'))) {
          sessionStorage.removeItem(k);
        }
      }
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.delete('tab');
        url.searchParams.delete('student');
        window.history.replaceState({}, '', url.pathname.startsWith('/admin') ? '/' : url.pathname + url.search);
      }
    } catch {
      // Ignore storage/history errors
    }
    setDemoSession(null);
    clearWorkspaceState();
    setActiveTabState('copilot');
    setMobileMenuOpen(false);
    setAuthFlowState(authUser ? 'loading_profile' : 'unauthenticated');
    if (authUser) {
      setWorkspaceInitRetryTick((t) => t + 1);
    }
    showToast('Signed out of Demo Mode.');
  };

  const handleCreateTaskAction = async (input: {
    title: string;
    description?: string;
    studentId: string;
    centerId?: string;
    assignedToUid: string;
    priority: TaskPriority;
    dueDate: string;
    dueTime?: string;
  }) => {
    const created = demoSession
      ? await createDemoTask(demoSession.token, input)
      : await createTask(input);
    setTasks((prev) => [created, ...prev]);
    showToast(`Task assigned to ${created.assignedToName}.`);
  };

  const handleUpdateTaskAction = async (
    taskId: string,
    patch: {
      status?: TaskStatus;
      assignedToUid?: string;
      priority?: TaskPriority;
      dueDate?: string;
    }
  ) => {
    const updated = demoSession
      ? await updateDemoTask(demoSession.token, taskId, patch)
      : await updateTask(taskId, patch);
    setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    showToast(`Updated task "${updated.title}".`);
  };

  const handleDeleteTaskAction = async (taskId: string) => {
    if (demoSession) {
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      showToast('Removed demo task.');
      return;
    }
    await deleteTask(taskId);
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    showToast('Task deleted.');
  };

  const handleResetDemoData = () => {
    if (authUser && !demoSession && isFirebaseConfigured && !useLocalDemo) {
      setWorkspaceInitRetryTick((t) => t + 1);
      showToast('Refreshed production workspace from Firestore.');
      return;
    }

    if (authUser) {
      setStoredNotifications([]);
      void resetWorkspaceInDb(authUser.uid).catch((err) => {
        setDbError(err instanceof Error ? err.message : 'Failed to reset Firestore workspace.');
      });
      showToast('Reset demo workspace state.');
      return;
    }

    setStudents(INITIAL_STUDENTS);
    setCalls(INITIAL_CALLS);
    setKnowledgeBase(INITIAL_KNOWLEDGE_BASE);
    setStoredNotifications([]);
    setSelectedStudentId(INITIAL_STUDENTS[0].id);
    localStorage.removeItem(DEMO_STORAGE_KEYS.students);
    localStorage.removeItem(DEMO_STORAGE_KEYS.calls);
    localStorage.removeItem(DEMO_STORAGE_KEYS.kb);
    localStorage.removeItem(DEMO_STORAGE_KEYS.notifications);
    showToast('Reset workspace to initial multi-campus seed records.');
  };

  const handleMarkNotificationRead = useCallback(
    (notificationId: string) => {
      const readAt = new Date().toISOString();
      setStoredNotifications((prev) =>
        prev.map((n) =>
          n.notificationId === notificationId && n.userId === currentActorId
            ? { ...n, status: 'read', readAt }
            : n
        )
      );
      if (authUser) {
        void markNotificationReadInDb(authUser.uid, notificationId, readAt).catch((err) => {
          setDbError(err instanceof Error ? err.message : 'Failed to mark notification as read.');
        });
      }
    },
    [authUser, currentActorId]
  );

  const handleMarkAllNotificationsRead = useCallback(() => {
    const unreadIds = activeNotifications
      .filter((n) => n.status === 'unread')
      .map((n) => n.notificationId);
    if (unreadIds.length === 0) return;

    const readAt = new Date().toISOString();
    const unreadSet = new Set(unreadIds);
    setStoredNotifications((prev) =>
      prev.map((n) =>
        n.userId === currentActorId && unreadSet.has(n.notificationId)
          ? { ...n, status: 'read', readAt }
          : n
      )
    );
    if (authUser) {
      void markAllNotificationsReadInDb(authUser.uid, unreadIds, readAt).catch((err) => {
        setDbError(err instanceof Error ? err.message : 'Failed to mark all notifications as read.');
      });
    }
    showToast('Marked all notifications as read.');
  }, [activeNotifications, authUser, currentActorId]);

  const handleUpdateNotificationSettings = useCallback(
    (next: NotificationSettings) => {
      setNotificationSettings(next);
      if (authUser) {
        void saveNotificationSettingsInDb(authUser.uid, next).catch((err) => {
          setDbError(err instanceof Error ? err.message : 'Failed to save notification settings.');
        });
      }
    },
    [authUser]
  );

  const handleOpenNotificationTarget = useCallback(
    (notification: AppNotification) => {
      if (notification.status === 'unread') {
        handleMarkNotificationRead(notification.notificationId);
      }
      const targetExists = students.some((s) => s.id === notification.studentId);
      if (!targetExists) {
        showToast('Referenced student record is no longer available.');
        return;
      }
      setSelectedStudentId(notification.studentId);
      setActiveTab('students');
    },
    [handleMarkNotificationRead, students]
  );

  const handleGlobalSearchNavigate = useCallback(
    (target: SearchDeepLinkTarget) => {
      if (target.studentId) {
        const matched = students.find((s) => s.id === target.studentId);
        if (matched) {
          setSelectedStudentId(matched.id);
        }
      }

      setDeepLinkState((prev) => ({
        seq: prev.seq + 1,
        callId: target.callId,
        notificationId: target.notificationId,
        kbCampus: target.kbCampus,
        adminSection: target.adminSection,
        adminSearchTerm: target.adminSearchTerm,
        highlightTerm: target.highlightTerm,
      }));

      if (target.openNotepad) {
        setNotepadOpenSignal((n) => n + 1);
      }

      setActiveTabState(target.tab);
      pushNavHistory(target.tab, target.studentId);
    },
    [students, pushNavHistory]
  );

  if (!demoSession && (authLoading || authFlowState === 'initializing')) {
    return <AuthLoadingScreen message="Verifying your account..." />;
  }

  if (!demoSession && ((!authUser && (!useLocalDemo || isFirebaseConfigured)) || authTransitioning)) {
    return (
      <AuthScreen
        onStartDemoSession={handleStartVisitorDemo}
        onContinueLocalDemo={!isFirebaseConfigured ? () => {
          setUseLocalDemo(true);
          setAuthFlowState('authorized');
        } : undefined}
        isTransitioning={authTransitioning}
      />
    );
  }

  if (!demoSession && isFirebaseConfigured && authUser && (authFlowState === 'loading_profile' || authFlowState === 'authenticated' || !sessionResolved)) {
    return <AuthLoadingScreen message="Setting up your workspace..." />;
  }

  if (!demoSession && isFirebaseConfigured && authUser && authFlowState === 'password_change_required') {
    return (
      <PasswordActivationScreen
        email={authUser.email ?? ''}
        displayName={adminSession?.displayName ?? authUser.displayName ?? undefined}
        onActivated={(nextSession) => {
          setAdminSession(nextSession);
          setAuthFlowState('authorized');
          showToast('Account activated. Welcome to CounselIQ!');
        }}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  if (!demoSession && isFirebaseConfigured && authUser && authFlowState === 'onboarding_required') {
    return (
      <>
        <OnboardingRequiredScreen
          email={authUser.email ?? ''}
          emailVerified={authUser.emailVerified}
          hasInviteToken={Boolean(pendingInviteToken)}
          onRetry={() => void refreshAdminSession()}
          onSignOut={() => void handleSignOut()}
        />
        {pendingInviteToken && (
          <InviteAcceptModal
            token={pendingInviteToken}
            userEmail={authUser.email ?? ''}
            onDismiss={() => setPendingInviteToken(null)}
            onAccepted={(msg) => {
              setPendingInviteToken(null);
              showToast(msg);
              void refreshAdminSession();
            }}
          />
        )}
      </>
    );
  }

  if (!demoSession && isFirebaseConfigured && authUser && authFlowState === 'pending_approval') {
    return (
      <PendingApprovalScreen
        email={authUser.email ?? ''}
        message={authStatusMessage ?? undefined}
        onRetry={() => void refreshAdminSession()}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  if (!demoSession && isFirebaseConfigured && authUser && authFlowState === 'access_denied') {
    return (
      <AccessDeniedScreen
        email={authUser.email ?? ''}
        reason={authStatusMessage ?? undefined}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  if (!demoSession && isFirebaseConfigured && authUser && authFlowState === 'error') {
    return (
      <AuthErrorScreen
        message={authStatusMessage || 'Failed to verify session with CounselIQ backend.'}
        onRetry={() => void refreshAdminSession()}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  const currentNav = ALL_NAV_ITEMS.find((n) => n.id === activeTab) ?? ALL_NAV_ITEMS[0];

  const selectedStudent = students.find((s) => s.id === selectedStudentId) ?? students[0];

  const overdueCommitmentsCount = calls.reduce(
    (sum, c) => sum + c.commitments.filter((cm) => cm.status === 'Overdue').length,
    0
  );
  const unreadNotificationsCount = activeNotifications.filter((n) => n.status === 'unread').length;
  const unreadBadgeLabel =
    unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount > 0 ? String(unreadNotificationsCount) : null;

  const renderSidebarContent = (isMobile = false) => {
    const isCompact = !isMobile && sidebarCollapsed;
    return (
      <>
        <nav
          className={`flex-1 py-4 space-y-5 overflow-y-auto ${isCompact ? 'px-2' : 'px-3'}`}
          aria-label="Primary navigation"
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.category} className="space-y-1.5">
              {!isCompact && (
                <div className="px-3 font-mono text-[11px] font-bold tracking-[0.06em] text-[var(--text-muted)] truncate">
                  {group.category}
                </div>
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const hasBadge =
                    (item.id === 'radar' && overdueCommitmentsCount > 0) ||
                    (item.id === 'notifications' && Boolean(unreadBadgeLabel));
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={isCompact ? item.label : undefined}
                      aria-label={item.label}
                      onClick={() => {
                        setActiveTab(item.id);
                        if (isMobile) setMobileMenuOpen(false);
                      }}
                      className={`relative w-full flex items-center ${
                        isCompact ? 'justify-center px-2 py-2.5' : 'justify-between gap-2 px-3 py-2.5'
                      } rounded-[8px] font-mono text-[13px] transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-[var(--bg-nav-active)] text-[var(--text-primary)] font-bold border border-[var(--border-primary)] shadow-[var(--shadow-subtle)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] font-normal border border-transparent'
                      }`}
                    >
                      {isActive && !isCompact && (
                        <span
                          className="absolute left-1 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-full bg-[var(--btn-primary-bg)]"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`flex items-center gap-2.5 min-w-0 ${
                          isActive && !isCompact ? 'pl-1.5' : ''
                        }`}
                      >
                        <Icon className="w-[18px] h-[18px] shrink-0" />
                        {!isCompact && <span className="truncate">{item.label}</span>}
                      </span>
                      {!isCompact && item.id === 'radar' && overdueCommitmentsCount > 0 && (
                        <span
                          className="font-mono text-[11px] tabular-nums font-bold px-1.5 py-0.5 rounded shrink-0"
                          style={{
                            backgroundColor: 'var(--status-danger-bg)',
                            color: 'var(--status-danger-text)',
                          }}
                        >
                          {overdueCommitmentsCount}
                        </span>
                      )}
                      {!isCompact && item.id === 'copilot' && <SidebarLiveDot />}
                      {!isCompact && item.id === 'notifications' && unreadBadgeLabel && (
                        <span
                          aria-label={`${unreadNotificationsCount} unread notifications`}
                          className="font-mono text-[11px] tabular-nums font-bold px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)] shrink-0"
                        >
                          {unreadBadgeLabel}
                        </span>
                      )}
                      {isCompact && hasBadge && (
                        <span
                          className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--btn-primary-bg)]"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {!demoSession && adminSession && (adminSession.role === 'super_admin' || adminSession.role === 'admin') && (
            <div className="space-y-1.5">
              {!isCompact && (
                <div className="px-3 font-mono text-[11px] font-bold tracking-[0.06em] text-[var(--text-muted)] truncate">
                  ADMINISTRATION
                </div>
              )}
              <div className="space-y-1">
                <button
                  type="button"
                  title={isCompact ? ADMIN_NAV_ITEM.label : undefined}
                  aria-label={ADMIN_NAV_ITEM.label}
                  onClick={() => {
                    setActiveTab('admin');
                    if (isMobile) setMobileMenuOpen(false);
                  }}
                  className={`relative w-full flex items-center ${
                    isCompact ? 'justify-center px-2 py-2.5' : 'justify-between gap-2 px-3 py-2.5'
                  } rounded-[8px] font-mono text-[13px] transition-colors whitespace-nowrap ${
                    activeTab === 'admin'
                      ? 'bg-[var(--bg-nav-active)] text-[var(--text-primary)] font-bold border border-[var(--border-primary)] shadow-[var(--shadow-subtle)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] font-normal border border-transparent'
                  }`}
                >
                  {activeTab === 'admin' && !isCompact && (
                    <span
                      className="absolute left-1 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-full bg-[var(--btn-primary-bg)]"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={`flex items-center gap-2.5 min-w-0 ${
                      activeTab === 'admin' && !isCompact ? 'pl-1.5' : ''
                    }`}
                  >
                    <ShieldCheck className="w-[18px] h-[18px] shrink-0" />
                    {!isCompact && <span className="truncate">{ADMIN_NAV_ITEM.label}</span>}
                  </span>
                  {!isCompact && (
                    <span className="font-mono text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)] shrink-0">
                      {adminSession.role === 'super_admin' ? 'ROOT' : 'ADMIN'}
                    </span>
                  )}
                </button>
              </div>
            </div>
          )}
        </nav>

        {/* Profile Card, Session Status & Auth Controls */}
        <div className={`border-t border-[var(--border-primary)] ${isCompact ? 'p-2.5 space-y-2' : 'p-3.5 space-y-2.5'}`}>
          {demoSession || authUser ? (
            <div
              className={`rounded-[10px] border border-[var(--border-primary)] bg-[var(--bg-card)] ${
                isCompact ? 'p-2 flex flex-col items-center gap-2' : 'p-2.5 space-y-2'
              }`}
            >
              {isCompact ? (
                <>
                  <span
                    title={`${profileIdentity.displayName} · ${profileIdentity.subtitle}${profileIdentity.email ? ` (${profileIdentity.email})` : ''}`}
                    className="w-8 h-8 rounded-full flex items-center justify-center font-mono text-xs font-bold shrink-0 bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]"
                  >
                    {profileIdentity.initials}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (isMobile) setMobileMenuOpen(false);
                      if (demoSession) handleExitDemoMode();
                      else void handleSignOut();
                    }}
                    title={demoSession ? 'Sign Out of Demo Mode' : 'Sign out'}
                    aria-label={demoSession ? 'Sign Out of Demo Mode' : 'Sign out'}
                    className="ciq-btn-ghost !min-h-[30px] !w-8 !px-0 rounded-[7px] hover:bg-[var(--bg-secondary)]"
                    style={{ color: 'var(--status-danger-text)' }}
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      title={
                        profileIdentity.email
                          ? `${profileIdentity.displayName} (${profileIdentity.email})`
                          : profileIdentity.displayName
                      }
                      className="w-9 h-9 rounded-full flex items-center justify-center font-mono text-xs font-bold shrink-0 bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]"
                    >
                      {profileIdentity.initials}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold text-[var(--text-primary)] truncate leading-tight">
                        {profileIdentity.displayName}
                      </div>
                      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--text-secondary)] truncate mt-0.5">
                        {demoSession ? `Demo · ${demoSession.persona.label}` : profileIdentity.subtitle}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (isMobile) setMobileMenuOpen(false);
                        if (demoSession) handleExitDemoMode();
                        else void handleSignOut();
                      }}
                      title={demoSession ? 'Sign Out of Demo Mode' : 'Sign out'}
                      aria-label={demoSession ? 'Sign Out of Demo Mode' : 'Sign out'}
                      className="w-8 h-8 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-elevated)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)] flex items-center justify-center shrink-0 transition-colors"
                      style={{ color: 'var(--status-danger-text)' }}
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>

                  <div className="pt-1.5 border-t border-[var(--border-primary)] flex items-center justify-between gap-2 min-w-0">
                    <span className="font-mono text-[10px] text-[var(--text-muted)] truncate">
                      {demoSession
                        ? demoSession.persona.centerSummary
                        : profileIdentity.email || 'Authenticated session'}
                    </span>
                    {!demoSession && (
                      <span
                        className="inline-flex items-center gap-1 font-mono text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0"
                        style={
                          dbInitialized
                            ? {
                                backgroundColor: 'var(--status-success-bg)',
                                borderColor: 'var(--status-success-border)',
                                color: 'var(--status-success-text)',
                              }
                            : {
                                backgroundColor: 'var(--status-warning-bg)',
                                borderColor: 'var(--status-warning-border)',
                                color: 'var(--status-warning-text)',
                              }
                        }
                      >
                        <Database className="w-2.5 h-2.5" />
                        {dbInitialized ? 'Synced' : 'Init'}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {!isCompact && (
                <div
                  className="px-3 py-2 rounded-[8px] border text-[11px] flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--status-warning-bg)',
                    borderColor: 'var(--status-warning-border)',
                    color: 'var(--status-warning-text)',
                  }}
                >
                  <span className="font-mono">Offline Demo</span>
                  <button
                    type="button"
                    onClick={() => setUseLocalDemo(false)}
                    className="font-mono font-bold underline"
                  >
                    Setup
                  </button>
                </div>
              )}

              <div className={`flex items-center ${isCompact ? 'justify-center' : 'gap-2.5'}`}>
                <span
                  title={`${demoCounselor.name} (${demoCounselor.campus})`}
                  className={`w-8 h-8 rounded-full flex items-center justify-center font-mono text-xs font-bold shrink-0 ${demoCounselor.avatarBg}`}
                >
                  {demoCounselor.initials}
                </span>
                {!isCompact && (
                  <div className="min-w-0 flex-1">
                    <label htmlFor={isMobile ? 'counselor-switcher-mobile' : 'counselor-switcher'} className="sr-only">
                      Active counselor
                    </label>
                    <select
                      id={isMobile ? 'counselor-switcher-mobile' : 'counselor-switcher'}
                      value={activeCounselorName}
                      onChange={(e) => setActiveCounselorName(e.target.value)}
                      className="w-full text-[13px] font-medium text-[var(--text-primary)] bg-transparent focus:outline-none cursor-pointer truncate"
                    >
                      {!COUNSELORS.some((c) => c.name === activeCounselorName) && (
                        <option value={activeCounselorName}>{activeCounselorName}</option>
                      )}
                      {COUNSELORS.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {demoCounselor.role} · {demoCounselor.campus}
                    </div>
                  </div>
                )}
              </div>

              {!demoSession && (!isFirebaseConfigured || useLocalDemo) && (
                <button
                  type="button"
                  title="Reset Demo"
                  aria-label="Reset Demo"
                  onClick={() => {
                    handleResetDemoData();
                    if (isMobile) setMobileMenuOpen(false);
                  }}
                  className={`ciq-btn-secondary !min-h-[34px] !text-[11px] ${
                    isCompact ? '!w-9 !px-0 mx-auto flex' : 'w-full !px-2.5'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  {!isCompact && <span>Reset Demo</span>}
                </button>
              )}
            </div>
          )}
        </div>
      </>
    );
  };

  return (
    <LiveCopilotProvider
      userId={demoSession ? `demo:${demoSession.persona.key}` : authUser?.uid ?? null}
      demoToken={demoSession?.token ?? null}
      students={students}
      selectedStudentId={selectedStudentId}
      onSelectStudent={setSelectedStudentId}
      counselorName={resolvedCounselorName}
      knowledgeBase={knowledgeBase}
      checklist={MANDATORY_CHECKLIST}
      scenarios={demoSession || !isFirebaseConfigured || useLocalDemo ? LIVE_DEMO_SCENARIOS : []}
      onViewStudentProfile={(studentId) => {
        setSelectedStudentId(studentId);
        setActiveTab('students');
      }}
      onSaveCallAnalysis={handleSaveCallAnalysis}
    >
    <RecordingAnalyzerProvider
      userId={demoSession ? `demo:${demoSession.persona.key}` : authUser?.uid ?? null}
      isDemoMode={Boolean(demoSession)}
      useOfflineDemo={!demoSession && (!isFirebaseConfigured || useLocalDemo)}
      students={students}
      selectedStudentId={selectedStudentId}
      onSelectStudent={setSelectedStudentId}
      counselorName={resolvedCounselorName}
      knowledgeBase={knowledgeBase}
      onSaveCallAnalysis={handleSaveCallAnalysis}
    >
    <div
      ref={dashboardRef}
      className="min-h-[100dvh] bg-[var(--bg-main)] text-[var(--text-primary)] flex"
    >
      {/* Desktop / Laptop Sidebar Navigation */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-primary)] z-20 transition-[width] duration-200 ${
          sidebarCollapsed ? 'lg:w-[68px]' : 'lg:w-[224px] xl:w-[256px]'
        }`}
      >
        <div
          className={`h-[64px] flex items-center border-b border-[var(--border-primary)] ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4 xl:px-5'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setActiveTab('copilot')}
                className="font-mono text-[17px] font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap"
              >
                CounselIQ
              </button>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] text-[var(--text-secondary)] border border-[var(--border-primary)]">
                AI
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="ciq-btn-ghost !min-h-[32px] !px-1.5"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile & Tablet Navigation Drawer (< 1024px) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-[272px] max-w-[85vw] bg-[var(--bg-sidebar)] h-full border-r border-[var(--border-primary)] flex flex-col z-50">
            <div className="h-[64px] px-4 flex items-center justify-between border-b border-[var(--border-primary)]">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[17px] font-bold tracking-tight text-[var(--text-primary)]">
                  CounselIQ
                </span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] text-[var(--text-secondary)] border border-[var(--border-primary)]">
                  AI
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="ciq-btn-ghost !px-2"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ${
          sidebarCollapsed ? 'lg:pl-[68px]' : 'lg:pl-[224px] xl:pl-[256px]'
        }`}
      >
        {/* Top Header */}
        <header className="min-h-[60px] sm:h-[64px] bg-[var(--bg-header)] border-b border-[var(--border-primary)] px-3 sm:px-5 lg:px-6 xl:px-8 flex items-center justify-between gap-2 sm:gap-3 lg:gap-4 sticky top-0 z-10">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden ciq-btn-ghost !px-2 -ml-1 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 font-mono text-[12px] min-w-0">
              <span className="text-[var(--text-muted)] hidden xl:inline shrink-0">
                Admissions Workspace
              </span>
              <span className="text-[var(--text-muted)] hidden xl:inline shrink-0" aria-hidden="true">
                /
              </span>
              <h1 className="font-mono text-[14px] sm:text-[15px] font-bold text-[var(--text-primary)] truncate">
                {currentNav.breadcrumb}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 sm:flex-1 sm:justify-end min-w-0 shrink-0 sm:shrink">
            {centers.length > 0 && activeTab !== 'admin' && (
              <div className="hidden md:flex items-center gap-1.5 shrink-0">
                <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                {centers.length > 1 ? (
                  <select
                    aria-label="Active workspace center"
                    value={activeCenterId}
                    onChange={(e) => setActiveCenterId(e.target.value)}
                    className="ciq-select !h-8 !py-0 !text-[11px] font-mono max-w-[165px]"
                  >
                    <option value="all">All Centers ({centers.length})</option>
                    {centers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="font-mono text-[11px] px-2 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-primary)]">
                    {centers[0].name} Center
                  </span>
                )}
              </div>
            )}
            <GlobalSearch
              userId={authUser?.uid ?? null}
              demoToken={demoSession?.token ?? null}
              demoPersonaKey={demoSession?.persona.key ?? null}
              useOfflineDemo={!demoSession && (!isFirebaseConfigured || useLocalDemo)}
              offlineDataset={
                !isFirebaseConfigured || useLocalDemo
                  ? {
                      actor: {
                        role: adminSession?.role ?? 'counselor',
                        institutionId: adminSession?.institutionId ?? null,
                        canAccessAdmin:
                          adminSession?.role === 'super_admin' || adminSession?.role === 'admin',
                        canViewUsers: false,
                        canViewInstitutions: false,
                      },
                      students,
                      notes: Object.values(loadDemoNotesMap()),
                      calls: isolatedCalls,
                      notifications: activeNotifications,
                      knowledgeBase,
                    }
                  : undefined
              }
              onNavigateTarget={handleGlobalSearchNavigate}
            />

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <ThemeToggle />
              {activeTab !== 'recording' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('recording')}
                  className="hidden md:inline-flex ciq-btn-secondary"
                >
                  <FileAudio className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">Upload Recording</span>
                  <span className="lg:hidden">Recording</span>
                </button>
              )}
              {activeTab !== 'copilot' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('copilot')}
                  className="ciq-btn-primary !px-2.5 sm:!px-3.5"
                >
                  <PhoneCall className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">Open Live Co-Pilot</span>
                  <span className="md:hidden">Co-Pilot</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Visitor Demo Isolation Banner */}
        {demoSession && (
          <div className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] px-3 sm:px-5 lg:px-6 xl:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shrink-0">
                <Sparkles className="w-3 h-3" />
                Demo Mode
              </span>
              <span className="text-[var(--text-primary)] font-medium truncate">
                {demoSession.persona.displayName} ({demoSession.persona.label})
              </span>
              <span className="text-[var(--text-muted)] hidden sm:inline">
                · Scope: {demoSession.persona.centerSummary} · Sandbox data isolated from live production DB
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label htmlFor="demo-persona-switch" className="sr-only">
                Switch demo persona
              </label>
              <select
                id="demo-persona-switch"
                disabled={demoSwitching}
                value={demoSession.persona.key}
                onChange={(e) => void handleStartVisitorDemo(e.target.value as DemoPersonaKey)}
                className="ciq-select !h-7 !py-0 !text-[11px] font-mono"
              >
                <option value="counselor">Switch: Counselor</option>
                <option value="admin">Switch: Admin</option>
                <option value="lead">Switch: Team Lead</option>
                <option value="super_admin">Switch: Super Admin</option>
              </select>
              <button
                type="button"
                onClick={handleExitDemoMode}
                className="ciq-btn-secondary !min-h-[28px] !px-2.5 !text-[11px] inline-flex items-center gap-1.5"
                style={{
                  color: 'var(--status-danger-text)',
                  borderColor: 'var(--status-danger-border)',
                }}
              >
                <LogOut className="w-3 h-3" />
                Sign Out
              </button>
            </div>
          </div>
        )}

        {/* Feedback Toast */}
        {toastMessage && (
          <div
            className="fixed top-[72px] left-3 right-3 sm:left-auto sm:right-6 sm:max-w-md z-50 px-4 py-3 rounded-[8px] font-mono text-xs font-bold shadow-[var(--shadow-elevated)]"
            style={{
              backgroundColor: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-text)',
            }}
          >
            {toastMessage}
          </div>
        )}

        {dbError && (
          <div
            className="mx-3.5 sm:mx-5 lg:mx-6 xl:mx-8 mt-4 px-4 py-2.5 rounded-[8px] border text-xs flex flex-wrap items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">Firestore sync notice: {dbError}</span>
            <button
              type="button"
              onClick={() => setDbError(null)}
              className="font-mono font-bold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main Viewport Container */}
        <main className="flex-1 px-3.5 sm:px-5 lg:px-6 xl:px-8 py-4 sm:py-6 pb-20 sm:pb-8 max-w-[1440px] w-full min-w-0 mx-auto">
          <ErrorBoundary
            scope={`tab:${activeTab}`}
            onResetWorkspace={() => setActiveTab('copilot')}
            onSignOut={authUser ? () => void handleSignOut() : undefined}
          >
          {!demoSession && isFirebaseConfigured && authUser && !workspaceLoaded && activeTab !== 'admin' ? (
            dbError && students.length === 0 ? (
              <div className="ciq-card p-6 sm:p-8 max-w-lg mx-auto space-y-4 text-center">
                <ShieldAlert className="w-8 h-8 mx-auto" style={{ color: 'var(--status-danger-text)' }} />
                <div className="space-y-1">
                  <h2 className="font-mono text-base font-bold text-[var(--text-primary)]">
                    Unable to Load Workspace Records
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] [overflow-wrap:anywhere]">{dbError}</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setWorkspaceInitRetryTick((t) => t + 1)}
                    className="ciq-btn-primary"
                  >
                    Retry Workspace Sync
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="ciq-btn-secondary"
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="ciq-card p-8 flex items-center justify-center gap-3 text-sm text-[var(--text-secondary)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--text-primary)]" />
                <span>Setting up your workspace...</span>
              </div>
            )
          ) : (
            <>
              {activeTab === 'copilot' && <LiveCopilotView />}

          {activeTab === 'recording' && (
            <RecordingAnalyzerView
              students={students}
              onViewStudentProfile={(studentId) => {
                setSelectedStudentId(studentId);
                setActiveTab('students');
              }}
            />
          )}

          {activeTab === 'students' && (
            <StudentDirectoryView
              students={students}
              calls={isolatedCalls}
              callsLoading={studentCallsLoading}
              demoToken={demoSession?.token ?? null}
              counselors={demoSession || !isFirebaseConfigured || useLocalDemo ? COUNSELORS : []}
              centers={centers}
              activeCenterId={activeCenterId}
              tasks={tasks}
              staffDirectory={staffDirectory}
              staffLoading={staffLoading}
              staffError={staffError}
              onRetryStaffDirectory={() => void reloadStaffDirectory()}
              useOfflineDemo={!demoSession && (!isFirebaseConfigured || useLocalDemo)}
              currentUserUid={demoSession ? `demo_u_${demoSession.persona.key}` : authUser?.uid ?? ''}
              currentUserRole={currentRole}
              canAssignTasks={canAssignTasks}
              canManageTasks={canManageTasks}
              canEditStudents={
                currentRole === 'super_admin' ||
                currentRole === 'admin' ||
                currentRole === 'lead' ||
                currentPermissions.includes('leads.edit')
              }
              canBulkImportStudents={Boolean(
                !demoSession &&
                  isFirebaseConfigured &&
                  authUser &&
                  (currentRole === 'super_admin' ||
                    currentRole === 'admin' ||
                    currentRole === 'lead' ||
                    (currentPermissions.includes('leads.edit') &&
                      currentPermissions.includes('leads.create')))
              )}
              onBulkImportedStudents={(imported) => {
                sharedStudentsRef.current = [
                  ...imported,
                  ...sharedStudentsRef.current.filter(
                    (s) => !imported.some((imp) => imp.id === s.id)
                  ),
                ];
                setStudents((prev) => {
                  const importedIds = new Set(imported.map((imp) => imp.id));
                  return [...imported, ...prev.filter((s) => !importedIds.has(s.id))];
                });
                if (imported[0]) {
                  setSelectedStudentId(imported[0].id);
                }
                showToast(`Imported ${imported.length} student${imported.length === 1 ? '' : 's'} into Firestore.`);
              }}
              workspaceError={!demoSession ? dbError : null}
              onRetryWorkspace={() => setWorkspaceInitRetryTick((t) => t + 1)}
              onCreateTask={handleCreateTaskAction}
              onUpdateTask={handleUpdateTaskAction}
              onDeleteTask={handleDeleteTaskAction}
              selectedStudentId={selectedStudentId}
              onSelectStudent={setSelectedStudentId}
              onAddStudent={handleAddStudent}
              onUpdateStudent={handleUpdateStudentAction}
              onStartLiveCallForStudent={(studentId) => {
                setSelectedStudentId(studentId);
                setActiveTab('copilot');
              }}
              onToggleCommitmentStatus={handleToggleCommitmentStatus}
              deepLinkCallId={deepLinkState.callId}
              deepLinkSeq={deepLinkState.seq}
              highlightTerm={deepLinkState.highlightTerm}
            />
          )}

          {activeTab === 'radar' && (
            <SuccessRadarView
              students={students}
              calls={isolatedCalls}
              counselors={demoSession || !isFirebaseConfigured || useLocalDemo ? COUNSELORS : []}
              centers={centers}
              tasks={tasks}
              staffDirectory={staffDirectory}
              staffLoading={staffLoading}
              staffError={staffError}
              useOfflineDemo={!demoSession && (!isFirebaseConfigured || useLocalDemo)}
              activeCenterId={activeCenterId}
              currentUserUid={demoSession ? `demo_u_${demoSession.persona.key}` : authUser?.uid ?? ''}
              currentUserRole={currentRole}
              canAssignTasks={canAssignTasks}
              canManageTasks={canManageTasks}
              onCreateTask={handleCreateTaskAction}
              onUpdateTask={handleUpdateTaskAction}
              onToggleCommitmentStatus={handleToggleCommitmentStatus}
              onOpenStudentDossier={(studentId) => {
                setSelectedStudentId(studentId);
                setActiveTab('students');
              }}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsKnowledgeView
              students={students}
              calls={isolatedCalls}
              knowledgeBase={knowledgeBase}
              centers={centers}
              tasks={tasks}
              activeCenterId={activeCenterId}
              onAddKnowledgeItem={handleAddKnowledgeItem}
              deepLinkCampus={deepLinkState.kbCampus}
              deepLinkSeq={deepLinkState.seq}
            />
          )}

          {activeTab === 'blueprint' && <FastApiBlueprintView />}

              {activeTab === 'notifications' && (
                <NotificationsView
                  notifications={activeNotifications}
                  students={students}
                  settings={notificationSettings}
                  onUpdateSettings={handleUpdateNotificationSettings}
                  onMarkAsRead={handleMarkNotificationRead}
                  onMarkAllAsRead={handleMarkAllNotificationsRead}
                  onOpenNotificationTarget={handleOpenNotificationTarget}
                  deepLinkNotificationId={deepLinkState.notificationId}
                  deepLinkSeq={deepLinkState.seq}
                />
              )}

              {activeTab === 'admin' && (
                !sessionResolved ? (
                  <div className="ciq-card p-8 flex items-center justify-center gap-3 text-sm text-[var(--text-secondary)]">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--text-primary)]" />
                    <span>Verifying administrative authorization...</span>
                  </div>
                ) : adminSession &&
                  (adminSession.role === 'super_admin' || adminSession.role === 'admin') ? (
                  <AdminDashboardView
                    session={adminSession}
                    onExitAdmin={() => setActiveTab('copilot')}
                    onToast={showToast}
                    onCentersChanged={setCenters}
                    externalSection={deepLinkState.adminSection}
                    externalSearchTerm={deepLinkState.adminSearchTerm}
                    deepLinkSeq={deepLinkState.seq}
                  />
                ) : (
                  <div className="ciq-card p-6 sm:p-8 max-w-lg mx-auto space-y-3 text-center">
                    <ShieldAlert className="w-8 h-8 mx-auto text-[var(--text-primary)]" />
                    <h2 className="font-mono text-base font-bold text-[var(--text-primary)]">
                      Administrator Privileges Required
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      The <code>/admin</code> console is restricted to verified Super Admin and authorized Admin accounts.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('copilot')}
                      className="ciq-btn-primary mx-auto"
                    >
                      Return to Live Co-Pilot
                    </button>
                  </div>
                )
              )}
            </>
          )}
          </ErrorBoundary>
        </main>
      </div>

      {pendingInviteToken && authUser && (
        <InviteAcceptModal
          token={pendingInviteToken}
          userEmail={authUser.email ?? ''}
          onDismiss={() => {
            setPendingInviteToken(null);
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('inviteToken');
              window.history.replaceState({}, '', url.pathname + url.search);
            }
          }}
          onAccepted={(msg) => {
            setPendingInviteToken(null);
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('inviteToken');
              window.history.replaceState({}, '', url.pathname + url.search);
            }
            showToast(msg);
            void refreshAdminSession();
          }}
        />
      )}

      {/* Persistent Student-Wise Floating Notepad across all tabs */}
      <FloatingNotepad
        activeStudent={selectedStudent}
        userId={demoSession ? null : authUser?.uid ?? null}
        externalOpenSignal={notepadOpenSignal}
        isMobileDrawerOpen={mobileMenuOpen}
      />
    </div>
    </RecordingAnalyzerProvider>
    </LiveCopilotProvider>
  );
}
