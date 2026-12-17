import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowUpDown,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  Eye,
  History,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  ShieldOff,
  Sliders,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import {
  createCenter,
  deleteCenterIfUnused,
  fetchAuthorizedCenters,
  updateCenter,
} from '../../services/workspaceApi';
import type { CenterRecord } from '../../types';
import {
  AdminApiError,
  assignCounselorTeamLead,
  createInstitutionRecord,
  createManagedUserOrInvite,
  deleteManagedUser,
  demoteUserAdmin,
  fetchAdminOverview,
  fetchAuditLogs,
  fetchInstitutions,
  fetchInvitations,
  fetchManagedUserDetail,
  fetchManagedUsers,
  fetchPlatformSecuritySettings,
  promoteUserAdmin,
  resendInvitationRecord,
  revokeInvitationRecord,
  savePlatformSecuritySettings,
  setManagedUserDisabled,
  updateAdminUserPermissions,
  updateInstitutionRecord,
  updateManagedUser,
} from '../../services/adminApi';
import {
  ADMIN_PERMISSION_META,
  type AdminDashboardOverview,
  type AdminPermission,
  type AuditLogEntry,
  type AuthSessionInfo,
  type InstitutionRecord,
  type InvitationRecord,
  type ManagedUser,
  type PlatformRole,
  type PlatformSecuritySettings,
} from '../../types/admin';
import { formatAdminDate, RoleBadge, StatusBadge } from './AdminBadges';
import {
  AddUserModal,
  CenterModal,
  DeleteUserModal,
  DemoteAdminModal,
  EditUserModal,
  InstitutionModal,
  PromoteAdminModal,
  ReauthModal,
  UserDetailDrawer,
} from './AdminModals';

type AdminSection =
  | 'overview'
  | 'users'
  | 'teams'
  | 'admins'
  | 'centers'
  | 'institutions'
  | 'invitations'
  | 'audit'
  | 'permissions'
  | 'settings';

interface AdminDashboardViewProps {
  session: AuthSessionInfo;
  onExitAdmin: () => void;
  onToast: (msg: string) => void;
  onCentersChanged?: (centers: CenterRecord[]) => void;
  externalSection?: AdminSection;
  externalSearchTerm?: string;
  deepLinkSeq?: number;
}

const PAGE_SIZE = 10;

export default function AdminDashboardView({
  session,
  onExitAdmin,
  onToast,
  onCentersChanged,
  externalSection,
  externalSearchTerm,
  deepLinkSeq,
}: AdminDashboardViewProps) {
  const can = useCallback(
    (perm: AdminPermission) =>
      session.role === 'super_admin' || session.permissions.includes(perm),
    [session]
  );

  const visibleTabs = useMemo(
    () =>
      (
        [
          { id: 'overview', label: 'Overview', icon: Activity, allowed: can('analytics.view') },
          { id: 'users', label: 'User Management', icon: Users, allowed: can('users.view') },
          { id: 'teams', label: 'Team Hierarchy', icon: Sliders, allowed: can('users.view') },
          {
            id: 'admins',
            label: 'Admin Management',
            icon: ShieldCheck,
            allowed: can('admins.view') || session.role === 'super_admin',
          },
          { id: 'centers', label: 'Centers Management', icon: MapPin, allowed: can('centers.view') || session.role === 'super_admin' },
          { id: 'institutions', label: 'Institutions', icon: Building2, allowed: can('institutions.view') },
          { id: 'invitations', label: 'Invitations', icon: Mail, allowed: can('users.view') },
          { id: 'audit', label: 'Activity Logs', icon: History, allowed: can('audit_logs.view') },
          {
            id: 'permissions',
            label: 'Security & Permissions',
            icon: KeyRound,
            allowed: can('settings.manage') || session.role === 'super_admin',
          },
          {
            id: 'settings',
            label: 'Settings',
            icon: Settings,
            allowed: can('settings.manage') || session.role === 'super_admin',
          },
        ] as Array<{ id: AdminSection; label: string; icon: typeof Users; allowed: boolean }>
      ).filter((t) => t.allowed),
    [can, session.role]
  );

  const [section, setSection] = useState<AdminSection>(visibleTabs[0]?.id ?? 'overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [credentialsMissing, setCredentialsMissing] = useState(
    !session.adminCredentialsConfigured
  );

  const [overview, setOverview] = useState<AdminDashboardOverview | null>(null);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [centers, setCenters] = useState<CenterRecord[]>([]);
  const [institutions, setInstitutions] = useState<InstitutionRecord[]>([]);
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [securitySettings, setSecuritySettings] = useState<PlatformSecuritySettings | null>(null);

  // User Directory filters, sorting & pagination
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!deepLinkSeq) return;
    if (externalSection && visibleTabs.some((t) => t.id === externalSection)) {
      setSection(externalSection);
    }
    if (externalSearchTerm !== undefined) {
      setSearchQuery(externalSearchTerm);
    }
  }, [deepLinkSeq, externalSection, externalSearchTerm, visibleTabs]);
  const [roleFilter, setRoleFilter] = useState<'all' | PlatformRole>('all');
  const [instFilter, setInstFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled' | 'deleted'>('all');
  const [sortBy, setSortBy] = useState<'email' | 'displayName' | 'role' | 'createdAt' | 'lastSignInAt'>('role');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  // Audit filters
  const [auditQuery, setAuditQuery] = useState('');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [teamCenterFilter, setTeamCenterFilter] = useState<string>('all');
  const [teamLeadFilter, setTeamLeadFilter] = useState<string>('all');

  // Permission editor selection
  const [selectedAdminUidForPerms, setSelectedAdminUidForPerms] = useState<string>('');
  const [draftPerms, setDraftPerms] = useState<AdminPermission[]>([]);
  const [savingPerms, setSavingPerms] = useState(false);

  // Settings draft
  const [settingsDraft, setSettingsDraft] = useState<PlatformSecuritySettings | null>(null);
  const [allowedDomainsText, setAllowedDomainsText] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Modals & Drawers
  const [showAddUser, setShowAddUser] = useState(false);
  const [detailUser, setDetailUser] = useState<ManagedUser | null>(null);
  const [editUserTarget, setEditUserTarget] = useState<ManagedUser | null>(null);
  const [promoteTarget, setPromoteTarget] = useState<ManagedUser | null>(null);
  const [demoteTarget, setDemoteTarget] = useState<ManagedUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ManagedUser | null>(null);
  const [disableConfirmTarget, setDisableConfirmTarget] = useState<ManagedUser | null>(null);
  const [disableBusy, setDisableBusy] = useState(false);
  const [instModalTarget, setInstModalTarget] = useState<{ open: boolean; item: InstitutionRecord | null }>({
    open: false,
    item: null,
  });
  const [centerModalTarget, setCenterModalTarget] = useState<{ open: boolean; item: CenterRecord | null }>({
    open: false,
    item: null,
  });
  const [reauthRetryFn, setReauthRetryFn] = useState<(() => Promise<void>) | null>(null);
  const [copiedInviteUrl, setCopiedInviteUrl] = useState<string | null>(null);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const loadAllInFlightRef = useRef<Promise<void> | null>(null);
  const loadedScopesRef = useRef<Set<'invitations' | 'audit' | 'settings'>>(new Set());

  // Quick candidate selector inside Admin Management tab
  const [promoteCandidateUid, setPromoteCandidateUid] = useState('');

  const loadAll = useCallback(
    async (
      silent = false,
      scopes?: Array<'overview' | 'users' | 'institutions' | 'invitations' | 'audit' | 'settings' | 'centers'>
    ) => {
      if (loadAllInFlightRef.current && !scopes) {
        return loadAllInFlightRef.current;
      }

      const targetScopes = new Set(
        scopes ?? ['overview', 'users', 'institutions', 'invitations', 'audit', 'settings', 'centers']
      );

      if (silent) setRefreshing(true);
      else setLoading(true);
      setErrorBanner(null);

      const runner = (async () => {
        try {
          const results = await Promise.allSettled([
            targetScopes.has('overview') && can('analytics.view')
              ? fetchAdminOverview()
              : Promise.resolve(undefined),
            targetScopes.has('users') && can('users.view')
              ? fetchManagedUsers()
              : Promise.resolve(undefined),
            targetScopes.has('institutions') && can('institutions.view')
              ? fetchInstitutions()
              : Promise.resolve(undefined),
            targetScopes.has('invitations') && can('users.view')
              ? fetchInvitations()
              : Promise.resolve(undefined),
            targetScopes.has('audit') && can('audit_logs.view')
              ? fetchAuditLogs(120)
              : Promise.resolve(undefined),
            targetScopes.has('settings') && (can('settings.manage') || session.role === 'super_admin')
              ? fetchPlatformSecuritySettings()
              : Promise.resolve(undefined),
            targetScopes.has('centers') && (can('centers.view') || session.role === 'super_admin')
              ? fetchAuthorizedCenters()
              : Promise.resolve(undefined),
          ]);

          const firstRejected = results.find((r) => r.status === 'rejected') as
            | PromiseRejectedResult
            | undefined;
          if (firstRejected?.reason instanceof AdminApiError) {
            if (firstRejected.reason.code === 'ADMIN_CREDENTIALS_MISSING') {
              setCredentialsMissing(true);
            } else {
              setErrorBanner(firstRejected.reason.message);
            }
          } else if (firstRejected) {
            setErrorBanner(
              firstRejected.reason instanceof Error
                ? firstRejected.reason.message
                : 'Failed to load administrative records.'
            );
          } else {
            setCredentialsMissing(false);
          }

          if (results[0].status === 'fulfilled' && results[0].value !== undefined) {
            setOverview(results[0].value);
          }
          if (results[1].status === 'fulfilled' && results[1].value !== undefined) {
            setUsers(results[1].value);
          }
          if (results[2].status === 'fulfilled' && results[2].value !== undefined) {
            setInstitutions(results[2].value);
          }
          if (results[3].status === 'fulfilled' && results[3].value !== undefined) {
            loadedScopesRef.current.add('invitations');
            setInvitations(results[3].value);
          }
          if (results[4].status === 'fulfilled' && results[4].value !== undefined) {
            loadedScopesRef.current.add('audit');
            setAuditLogs(results[4].value);
          }
          if (results[5].status === 'fulfilled' && results[5].value !== undefined) {
            loadedScopesRef.current.add('settings');
            setSecuritySettings(results[5].value);
            setSettingsDraft(results[5].value);
            setAllowedDomainsText(results[5].value.allowedDomains.join(', '));
          }
          if (results[6].status === 'fulfilled' && results[6].value !== undefined) {
            setCenters(results[6].value);
            onCentersChanged?.(results[6].value);
          }
        } finally {
          setLoading(false);
          setRefreshing(false);
          if (!scopes) {
            loadAllInFlightRef.current = null;
          }
        }
      })();

      if (!scopes) {
        loadAllInFlightRef.current = runner;
      }
      return runner;
    },
    [can, session.role, onCentersChanged]
  );

  useEffect(() => {
    void loadAll(false, ['overview', 'users', 'institutions', 'centers']);
  }, [loadAll]);

  // Lazily fetch secondary tabs only when opened for the first time
  useEffect(() => {
    if (section === 'invitations' && !loadedScopesRef.current.has('invitations')) {
      void loadAll(true, ['invitations']);
    } else if (section === 'audit' && !loadedScopesRef.current.has('audit')) {
      void loadAll(true, ['audit']);
    } else if (
      (section === 'settings' || section === 'permissions') &&
      !loadedScopesRef.current.has('settings')
    ) {
      void loadAll(true, ['settings']);
    }
  }, [section, loadAll]);

  const runWithReauthHandling = useCallback(async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 428 && err.code === 'REAUTH_REQUIRED') {
        setReauthRetryFn(() => action);
        return;
      }
      throw err;
    }
  }, []);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (instFilter !== 'all') {
        if (instFilter === '__none__' && u.institutionId !== null) return false;
        if (instFilter !== '__none__' && u.institutionId !== instFilter) return false;
      }
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (q && !u.email.toLowerCase().includes(q) && !u.displayName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    const roleRank: Record<PlatformRole, number> = {
      super_admin: 0,
      admin: 1,
      lead: 2,
      counselor: 3,
      viewer: 4,
    };

    const sorted = [...list].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'role') cmp = roleRank[a.role] - roleRank[b.role];
      else if (sortBy === 'displayName') cmp = a.displayName.localeCompare(b.displayName);
      else if (sortBy === 'email') cmp = a.email.localeCompare(b.email);
      else if (sortBy === 'createdAt') cmp = (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
      else if (sortBy === 'lastSignInAt') cmp = (a.lastSignInAt ?? '').localeCompare(b.lastSignInAt ?? '');
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [users, searchQuery, roleFilter, instFilter, statusFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const pagedUsers = filteredUsers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, roleFilter, instFilter, statusFilter]);

  const adminUsers = useMemo(
    () => users.filter((u) => (u.role === 'super_admin' || u.role === 'admin') && u.status !== 'deleted'),
    [users]
  );

  const promotableUsers = useMemo(
    () =>
      users.filter(
        (u) => u.status === 'active' && u.role !== 'super_admin'
      ),
    [users]
  );

  const activeTeamLeads = useMemo(
    () =>
      users
        .filter((u) => u.status === 'active' && u.role === 'lead')
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [users]
  );

  const activeCounselors = useMemo(
    () =>
      users
        .filter((u) => u.status === 'active' && u.role === 'counselor')
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [users]
  );

  const handleAssignTeamLeadAction = async (counselor: ManagedUser, nextLeadUid: string | null) => {
    const key = `team-assign:${counselor.uid}`;
    if (busyActionKey === key) return;
    setBusyActionKey(key);
    try {
      await assignCounselorTeamLead(counselor.uid, nextLeadUid);
      const nextLeadName = nextLeadUid
        ? activeTeamLeads.find((tl) => tl.uid === nextLeadUid)?.displayName ?? 'Team Lead'
        : null;
      onToast(
        nextLeadName
          ? `Assigned ${counselor.displayName} under Team Lead ${nextLeadName}.`
          : `Removed ${counselor.displayName} from their Reporting Team Lead.`
      );
      await loadAll(true, ['users', 'overview']);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update team assignment.');
    } finally {
      setBusyActionKey((cur) => (cur === key ? null : cur));
    }
  };

  const ordinaryAdminAccounts = useMemo(
    () => users.filter((u) => u.role === 'admin' && u.status !== 'deleted'),
    [users]
  );

  useEffect(() => {
    if (!ordinaryAdminAccounts.length) {
      setSelectedAdminUidForPerms('');
      setDraftPerms([]);
      return;
    }
    const existing = ordinaryAdminAccounts.find((a) => a.uid === selectedAdminUidForPerms);
    const chosen = existing ?? ordinaryAdminAccounts[0];
    if (!existing) setSelectedAdminUidForPerms(chosen.uid);
    setDraftPerms(chosen.permissions);
  }, [ordinaryAdminAccounts, selectedAdminUidForPerms]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (log) =>
        log.action.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.targetLabel.toLowerCase().includes(q) ||
        log.requestId.toLowerCase().includes(q)
    );
  }, [auditLogs, auditQuery]);

  const handleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const handleOpenUserDetail = async (user: ManagedUser) => {
    setDetailUser(user);
    try {
      const fresh = await fetchManagedUserDetail(user.uid);
      setDetailUser(fresh);
    } catch {
      // Keep snapshot if detail count lookup fails
    }
  };

  const handleConfirmDisableToggle = async () => {
    if (!disableConfirmTarget || disableBusy) return;
    setDisableBusy(true);
    const nextDisabled = disableConfirmTarget.status === 'active';
    try {
      await setManagedUserDisabled(disableConfirmTarget.uid, nextDisabled);
      onToast(
        nextDisabled
          ? `Disabled ${disableConfirmTarget.email} and revoked active refresh tokens.`
          : `Re-enabled ${disableConfirmTarget.email}.`
      );
      setDisableConfirmTarget(null);
      await loadAll(true, ['users', 'overview']);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update user status.');
    } finally {
      setDisableBusy(false);
    }
  };

  const handleSavePermissions = async () => {
    if (!selectedAdminUidForPerms) return;
    setSavingPerms(true);
    try {
      await runWithReauthHandling(async () => {
        await updateAdminUserPermissions(selectedAdminUidForPerms, draftPerms);
        onToast('Updated administrator permissions and forced token refresh.');
        await loadAll(true, ['users', 'overview']);
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save permissions.');
    } finally {
      setSavingPerms(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    setSavingSettings(true);
    try {
      await runWithReauthHandling(async () => {
        const domains = allowedDomainsText
          .split(',')
          .map((d) => d.trim().toLowerCase())
          .filter(Boolean);
        const saved = await savePlatformSecuritySettings({
          requireEmailVerifiedForPrivilege: settingsDraft.requireEmailVerifiedForPrivilege,
          allowPublicSignup: settingsDraft.allowPublicSignup,
          reauthWindowMinutes: settingsDraft.reauthWindowMinutes,
          allowedDomains: domains,
        });
        setSecuritySettings(saved);
        setSettingsDraft(saved);
        onToast('Platform security settings updated and recorded in audit logs.');
        await loadAll(true, ['overview']);
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Top Admin Header Banner */}
      <div className="ciq-card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-mono text-base sm:text-lg font-bold text-[var(--text-primary)]">
              CounselIQ Administration Console
            </h2>
            <RoleBadge role={session.role} isProtected={session.isProtectedInitialSuperAdmin} />
          </div>
          <p className="text-xs text-[var(--text-secondary)] [overflow-wrap:anywhere]">
            Signed in as <strong className="text-[var(--text-primary)]">{session.email}</strong>
            {session.institutionId ? ` · Institution Scope: ${session.institutionId}` : ' · Platform-Wide Authority'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={refreshing}
            className="ciq-btn-secondary !min-h-[36px]"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {can('users.create') && (
            <button
              type="button"
              onClick={() => setShowAddUser(true)}
              className="ciq-btn-primary !min-h-[36px]"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add / Invite User</span>
            </button>
          )}
          <button
            type="button"
            onClick={onExitAdmin}
            className="ciq-btn-secondary !min-h-[36px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Workspace</span>
          </button>
        </div>
      </div>

      {/* Admin SDK Configuration Notice */}
      {credentialsMissing && (
        <div
          className="p-4 rounded-[10px] border text-xs space-y-1.5"
          style={{
            backgroundColor: 'var(--status-warning-bg)',
            borderColor: 'var(--status-warning-border)',
            color: 'var(--status-warning-text)',
          }}
        >
          <div className="font-mono font-bold">
            FIREBASE ADMIN SERVICE ACCOUNT CREDENTIALS REQUIRED FOR LIVE DIRECTORY & CLAIM WRITES
          </div>
          <p>
            <code>FIREBASE_SERVICE_ACCOUNT_JSON</code> (or <code>GOOGLE_APPLICATION_CREDENTIALS</code>) is not attached in this server&apos;s environment yet. Set your Firebase service account JSON on the server and run{' '}
            <code>npx tsx scripts/provision-super-admin.ts</code> to enable full user listing, custom claims, invitations, and audit logs.
          </p>
        </div>
      )}

      {errorBanner && (
        <div
          className="p-3.5 rounded-[10px] border text-xs flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger-border)',
            color: 'var(--status-danger-text)',
          }}
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="font-mono font-bold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Responsive Sub-Navigation Tabs */}
      <nav
        aria-label="Admin sections"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[var(--border-primary)]"
      >
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-[8px] font-mono text-xs whitespace-nowrap transition-colors shrink-0 ${
                active
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] font-bold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {loading ? (
        <div className="ciq-card p-10 flex items-center justify-center gap-3 text-sm text-[var(--text-secondary)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--text-primary)]" />
          <span>Loading live platform governance data...</span>
        </div>
      ) : (
        <>
          {/* 1. OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {[
                  { label: 'Total Registered Users', value: overview?.stats.totalUsers ?? 0, icon: Users },
                  { label: 'Active Accounts', value: overview?.stats.activeUsers ?? 0, icon: UserCheck },
                  { label: 'Disabled Accounts', value: overview?.stats.disabledUsers ?? 0, icon: UserX },
                  {
                    label: 'Administrators',
                    value: overview?.stats.totalAdmins ?? 0,
                    sub: `${overview?.stats.totalSuperAdmins ?? 0} Super Admin`,
                    icon: ShieldCheck,
                  },
                  {
                    label: 'Institutions',
                    value: overview?.stats.totalInstitutions ?? 0,
                    sub: `${overview?.stats.activeInstitutions ?? 0} active`,
                    icon: Building2,
                  },
                  { label: 'New Users (7 Days)', value: overview?.stats.recentUsers7d ?? 0, icon: Plus },
                  { label: 'Pending Invitations', value: overview?.stats.pendingInvitations ?? 0, icon: Mail },
                  { label: 'Recent Audit Events', value: overview?.recentActivity.length ?? 0, icon: History },
                ].map((stat) => {
                  const Icon = stat.icon;
                  return (
                    <div key={stat.label} className="ciq-card p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                        <span className="font-mono text-[11px] font-bold uppercase tracking-wider">
                          {stat.label}
                        </span>
                        <Icon className="w-4 h-4 shrink-0" />
                      </div>
                      <div className="font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                        {stat.value}
                      </div>
                      {stat.sub && (
                        <div className="text-[11px] text-[var(--text-secondary)]">{stat.sub}</div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="ciq-card overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-primary)] flex items-center justify-between gap-2">
                  <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                    Recent Administrative Activity
                  </h3>
                  {can('audit_logs.view') && (
                    <button
                      type="button"
                      onClick={() => setSection('audit')}
                      className="font-mono text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline"
                    >
                      View all logs
                    </button>
                  )}
                </div>
                {!overview?.recentActivity.length ? (
                  <div className="p-6 text-xs text-[var(--text-secondary)]">
                    No administrative events recorded yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-primary)]">
                    {overview.recentActivity.slice(0, 8).map((entry) => (
                      <div
                        key={entry.id}
                        className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-[var(--text-primary)]">
                              {entry.action}
                            </span>
                            <StatusBadge status={entry.status === 'success' ? 'active' : 'revoked'} />
                          </div>
                          <div className="text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                            Actor: <strong className="text-[var(--text-primary)]">{entry.actorEmail}</strong> → Target:{' '}
                            <span className="font-mono">{entry.targetLabel}</span>
                          </div>
                        </div>
                        <div className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
                          {formatAdminDate(entry.timestamp)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 2. USER MANAGEMENT */}
          {section === 'users' && (
            <div className="space-y-4">
              {/* Filter Bar */}
              <div className="ciq-card p-3.5 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                <div className="relative lg:col-span-2">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name or email..."
                    className="ciq-input w-full !pl-9"
                  />
                </div>
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as 'all' | PlatformRole)}
                  className="ciq-input w-full"
                  aria-label="Filter by role"
                >
                  <option value="all">All Roles</option>
                  <option value="super_admin">Super Admin</option>
                  <option value="admin">Admin</option>
                  <option value="lead">Team Lead</option>
                  <option value="counselor">Counselor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <select
                  value={instFilter}
                  onChange={(e) => setInstFilter(e.target.value)}
                  className="ciq-input w-full"
                  aria-label="Filter by institution"
                >
                  <option value="all">All Institutions</option>
                  <option value="__none__">Unassigned / Platform</option>
                  {institutions.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'all' | 'active' | 'disabled' | 'deleted')
                  }
                  className="ciq-input w-full"
                  aria-label="Filter by status"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                  <option value="deleted">Deleted (Archived)</option>
                </select>
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block ciq-card overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] font-mono text-[11px] text-[var(--text-secondary)]">
                      <th className="py-3 px-4">
                        <button type="button" onClick={() => handleSort('displayName')} className="inline-flex items-center gap-1 font-bold">
                          USER <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-3 px-3">
                        <button type="button" onClick={() => handleSort('role')} className="inline-flex items-center gap-1 font-bold">
                          ROLE <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-3 px-3">INSTITUTION</th>
                      <th className="py-3 px-3">STATUS</th>
                      <th className="py-3 px-3">
                        <button type="button" onClick={() => handleSort('createdAt')} className="inline-flex items-center gap-1 font-bold">
                          CREATED <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-3 px-3">
                        <button type="button" onClick={() => handleSort('lastSignInAt')} className="inline-flex items-center gap-1 font-bold">
                          LAST SIGN-IN <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-3 px-4 text-right">ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-primary)]">
                    {pagedUsers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-[var(--text-secondary)]">
                          No matching users found.
                        </td>
                      </tr>
                    ) : (
                      pagedUsers.map((u) => (
                        <tr key={u.uid} className="hover:bg-[var(--bg-secondary)]/50">
                          <td className="py-3 px-4">
                            <div className="font-medium text-[var(--text-primary)]">{u.displayName}</div>
                            <div className="font-mono text-[11px] text-[var(--text-secondary)]">{u.email}</div>
                            <div className="text-[10px] text-[var(--text-muted)]">
                              {u.emailVerified ? 'Verified' : 'Unverified email'}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <RoleBadge role={u.role} isProtected={u.isProtectedInitialSuperAdmin} />
                            {u.role === 'counselor' && (
                              <div className="text-[10px] text-[var(--text-muted)] mt-1">
                                Lead: {u.teamLeadName ?? 'Unassigned'}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-[var(--text-secondary)]">
                            {u.institutionName ?? 'Platform'}
                          </td>
                          <td className="py-3 px-3">
                            <StatusBadge status={u.status} />
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                            {formatAdminDate(u.createdAt)}
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                            {formatAdminDate(u.lastSignInAt)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                title="View Details"
                                onClick={() => void handleOpenUserDetail(u)}
                                className="ciq-btn-ghost !min-h-[30px] !px-2"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {can('users.edit') && u.status !== 'deleted' && (
                                <button
                                  type="button"
                                  title="Edit User"
                                  onClick={() => setEditUserTarget(u)}
                                  className="ciq-btn-ghost !min-h-[30px] !px-2"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {session.role === 'super_admin' &&
                                can('admins.promote') &&
                                u.status === 'active' &&
                                u.role !== 'super_admin' && (
                                  <button
                                    type="button"
                                    title="Make Admin"
                                    onClick={() => setPromoteTarget(u)}
                                    className="ciq-btn-secondary !min-h-[30px] !px-2.5 !text-[11px]"
                                  >
                                    Make Admin
                                  </button>
                                )}
                              {can('users.disable') &&
                                !u.isProtectedInitialSuperAdmin &&
                                u.uid !== session.uid &&
                                u.status !== 'deleted' && (
                                  <button
                                    type="button"
                                    title={u.status === 'active' ? 'Disable User' : 'Enable User'}
                                    onClick={() => setDisableConfirmTarget(u)}
                                    className="ciq-btn-ghost !min-h-[30px] !px-2"
                                  >
                                    {u.status === 'active' ? (
                                      <UserX className="w-3.5 h-3.5" />
                                    ) : (
                                      <UserCheck className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                              {can('users.delete') &&
                                !u.isProtectedInitialSuperAdmin &&
                                u.uid !== session.uid &&
                                u.status !== 'deleted' && (
                                  <button
                                    type="button"
                                    title="Delete Account"
                                    onClick={() => setDeleteTarget(u)}
                                    className="ciq-btn-ghost !min-h-[30px] !px-2"
                                    style={{ color: 'var(--status-danger-text)' }}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile / Small Tablet Cards (< 768px) */}
              <div className="md:hidden space-y-3">
                {pagedUsers.length === 0 ? (
                  <div className="ciq-card p-6 text-center text-xs text-[var(--text-secondary)]">
                    No matching users found.
                  </div>
                ) : (
                  pagedUsers.map((u) => (
                    <div key={u.uid} className="ciq-card p-4 space-y-3 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-[var(--text-primary)] truncate">
                            {u.displayName}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                            {u.email}
                          </div>
                        </div>
                        <StatusBadge status={u.status} />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <RoleBadge role={u.role} isProtected={u.isProtectedInitialSuperAdmin} />
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          {u.institutionName ?? 'Platform'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-primary)]">
                        <button
                          type="button"
                          onClick={() => void handleOpenUserDetail(u)}
                          className="ciq-btn-secondary !min-h-[32px] !text-[11px]"
                        >
                          Details
                        </button>
                        {can('users.edit') && u.status !== 'deleted' && (
                          <button
                            type="button"
                            onClick={() => setEditUserTarget(u)}
                            className="ciq-btn-secondary !min-h-[32px] !text-[11px]"
                          >
                            Edit
                          </button>
                        )}
                        {session.role === 'super_admin' &&
                          u.status === 'active' &&
                          u.role !== 'super_admin' && (
                            <button
                              type="button"
                              onClick={() => setPromoteTarget(u)}
                              className="ciq-btn-primary !min-h-[32px] !text-[11px]"
                            >
                              Make Admin
                            </button>
                          )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span className="font-mono">
                    Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredUsers.length)} of{' '}
                    {filteredUsers.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="ciq-btn-secondary !min-h-[32px] !px-2.5"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-mono px-2">
                      {page} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="ciq-btn-secondary !min-h-[32px] !px-2.5"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. ADMIN MANAGEMENT */}
          {section === 'admins' && (
            <div className="space-y-4">
              {session.role === 'super_admin' && promotableUsers.length > 0 && (
                <div className="ciq-card p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div className="flex-1 space-y-1 min-w-0">
                    <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                      APPOINT NEW ADMINISTRATOR
                    </label>
                    <select
                      value={promoteCandidateUid}
                      onChange={(e) => setPromoteCandidateUid(e.target.value)}
                      className="ciq-input w-full"
                    >
                      <option value="">Select verified active user to promote...</option>
                      {promotableUsers.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName} ({u.email}) — Current: {u.role}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={!promoteCandidateUid}
                    onClick={() => {
                      const target = users.find((u) => u.uid === promoteCandidateUid);
                      if (target) setPromoteTarget(target);
                    }}
                    className="ciq-btn-primary shrink-0"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Make Admin</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {adminUsers.map((adm) => (
                  <div key={adm.uid} className="ciq-card p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-[var(--text-primary)] truncate">
                          {adm.displayName}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                          {adm.email}
                        </div>
                      </div>
                      <RoleBadge role={adm.role} isProtected={adm.isProtectedInitialSuperAdmin} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                      <StatusBadge status={adm.status} />
                      <span>Scope: {adm.institutionName ?? 'All Institutions'}</span>
                      <span>·</span>
                      <span>{adm.permissions.length} permissions</span>
                    </div>

                    {adm.isProtectedInitialSuperAdmin && (
                      <div className="p-2.5 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                        <Lock className="w-3.5 h-3.5 shrink-0 text-[var(--text-primary)]" />
                        <span>Initial Super Admin safeguard active — immutable & non-demotable.</span>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-primary)]">
                      <button
                        type="button"
                        onClick={() => void handleOpenUserDetail(adm)}
                        className="ciq-btn-secondary !min-h-[32px] !text-[11px]"
                      >
                        Inspect Claims
                      </button>
                      {session.role === 'super_admin' && adm.role === 'admin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAdminUidForPerms(adm.uid);
                            setSection('permissions');
                          }}
                          className="ciq-btn-secondary !min-h-[32px] !text-[11px]"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          <span>Edit Permissions</span>
                        </button>
                      )}
                      {session.role === 'super_admin' &&
                        !adm.isProtectedInitialSuperAdmin &&
                        adm.uid !== session.uid && (
                          <button
                            type="button"
                            onClick={() => setDemoteTarget(adm)}
                            className="ciq-btn-secondary !min-h-[32px] !text-[11px]"
                            style={{ color: 'var(--status-danger-text)' }}
                          >
                            <ShieldOff className="w-3.5 h-3.5" />
                            <span>Remove Admin Access</span>
                          </button>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3B. CENTERS MANAGEMENT */}
          {section === 'centers' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--text-secondary)]">
                  Manage counseling centers dynamically. Stable center IDs isolate leads, calls, tasks, notifications, and analytics.
                </p>
                {session.role === 'super_admin' && (
                  <button
                    type="button"
                    onClick={() => setCenterModalTarget({ open: true, item: null })}
                    className="ciq-btn-primary !min-h-[36px]"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Center</span>
                  </button>
                )}
              </div>

              {centers.length === 0 ? (
                <div className="ciq-card p-8 text-center text-xs text-[var(--text-secondary)]">
                  No counseling centers found. Super Admins can create a new center above.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {centers.map((c) => {
                    const staffCount = users.filter((u) => u.centerIds?.includes(c.id)).length;
                    return (
                      <div key={c.id} className="ciq-card p-4 sm:p-5 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="font-mono text-sm font-bold text-[var(--text-primary)] truncate">
                              {c.name}
                            </h3>
                            <div className="font-mono text-[11px] text-[var(--text-muted)]">
                              Code: {c.code} · ID: {c.id}
                            </div>
                          </div>
                          <StatusBadge status={c.status} />
                        </div>

                        <div className="text-xs text-[var(--text-secondary)] space-y-1">
                          <div>Location: <strong className="text-[var(--text-primary)]">{c.location}</strong></div>
                          <div>Assigned Staff: <strong className="font-mono text-[var(--text-primary)]">{staffCount}</strong></div>
                          {c.description && <p className="text-[11px] text-[var(--text-muted)]">{c.description}</p>}
                          {(c.contactEmail || c.contactPhone) && (
                            <div className="text-[11px]">
                              Contact: {[c.contactEmail, c.contactPhone].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </div>

                        {(session.role === 'super_admin' || can('centers.edit')) && (
                          <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-primary)]">
                            <button
                              type="button"
                              onClick={() => setCenterModalTarget({ open: true, item: c })}
                              className="ciq-btn-secondary !min-h-[32px] !text-[11px]"
                            >
                              <Edit3 className="w-3 h-3" />
                              Edit Center
                            </button>
                            <button
                              type="button"
                              disabled={busyActionKey === `center-toggle:${c.id}`}
                              onClick={() => {
                                const key = `center-toggle:${c.id}`;
                                if (busyActionKey === key) return;
                                setBusyActionKey(key);
                                void updateCenter(c.id, {
                                  status: c.status === 'active' ? 'inactive' : 'active',
                                })
                                  .then(() => {
                                    onToast(
                                      c.status === 'active'
                                        ? `Deactivated center ${c.name}.`
                                        : `Activated center ${c.name}.`
                                    );
                                    void loadAll(true, ['centers', 'overview']);
                                  })
                                  .catch((err) =>
                                    onToast(err instanceof Error ? err.message : 'Unable to update center status.')
                                  )
                                  .finally(() => setBusyActionKey((cur) => (cur === key ? null : cur)));
                              }}
                              className="ciq-btn-secondary !min-h-[32px] !text-[11px]"
                            >
                              {c.status === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                            {session.role === 'super_admin' && (
                              <button
                                type="button"
                                disabled={busyActionKey === `center-delete:${c.id}`}
                                onClick={() => {
                                  const key = `center-delete:${c.id}`;
                                  if (busyActionKey === key) return;
                                  setBusyActionKey(key);
                                  void deleteCenterIfUnused(c.id)
                                    .then(() => {
                                      onToast(`Removed unused center ${c.name}.`);
                                      void loadAll(true, ['centers', 'overview']);
                                    })
                                    .catch((err) =>
                                      onToast(
                                        err instanceof Error
                                          ? err.message
                                          : 'Center has assigned users, leads, or tasks and cannot be deleted.'
                                      )
                                    )
                                    .finally(() => setBusyActionKey((cur) => (cur === key ? null : cur)));
                                }}
                                className="ciq-btn-ghost !min-h-[32px] !text-[11px]"
                                style={{ color: 'var(--status-danger-text)' }}
                              >
                                <Trash2 className="w-3 h-3" />
                                Archive
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TEAM HIERARCHY (Team Leads -> Counselors) */}
          {section === 'teams' && (
            <div className="space-y-4">
              <div className="ciq-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                    Team Lead — Counselor Reporting Hierarchy
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Assign active counselors to a single Reporting Team Lead within compatible center &amp; institution scopes.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter team hierarchy by center"
                    value={teamCenterFilter}
                    onChange={(e) => setTeamCenterFilter(e.target.value)}
                    className="ciq-input !h-8 !py-0 !text-xs w-auto"
                  >
                    <option value="all">All Permitted Centers</option>
                    {centers.filter((c) => c.status === 'active').map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter team hierarchy by Team Lead"
                    value={teamLeadFilter}
                    onChange={(e) => setTeamLeadFilter(e.target.value)}
                    className="ciq-input !h-8 !py-0 !text-xs w-auto"
                  >
                    <option value="all">All Team Leads ({activeTeamLeads.length})</option>
                    {activeTeamLeads.map((tl) => (
                      <option key={tl.uid} value={tl.uid}>
                        {tl.displayName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {activeTeamLeads.length === 0 ? (
                <div className="ciq-card p-8 text-center text-xs text-[var(--text-secondary)] space-y-2">
                  <p>No active Team Lead accounts exist yet. Create or update a user with the Team Lead role first.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {activeTeamLeads
                    .filter((tl) => {
                      if (teamLeadFilter !== 'all' && tl.uid !== teamLeadFilter) return false;
                      if (teamCenterFilter !== 'all' && !tl.centerIds.includes(teamCenterFilter)) return false;
                      return true;
                    })
                    .map((tl) => {
                      const reports = activeCounselors.filter(
                        (c) =>
                          c.teamLeadUid === tl.uid &&
                          (teamCenterFilter === 'all' || c.centerIds.includes(teamCenterFilter))
                      );
                      const compatibleLeads = activeTeamLeads.filter(
                        (other) =>
                          other.uid !== tl.uid &&
                          (!tl.institutionId || !other.institutionId || other.institutionId === tl.institutionId)
                      );
                      return (
                        <div key={tl.uid} className="ciq-card p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2 border-b border-[var(--border-primary)] pb-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-bold text-[var(--text-primary)]">
                                  {tl.displayName}
                                </span>
                                <RoleBadge role="lead" />
                              </div>
                              <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                                {tl.email}
                              </div>
                              <div className="flex flex-wrap gap-1.5 mt-1.5">
                                {(tl.centerNames ?? tl.centerIds).map((cname) => (
                                  <span
                                    key={cname}
                                    className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)]"
                                  >
                                    {cname}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <span className="font-mono text-[11px] font-bold px-2 py-1 rounded bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)] shrink-0">
                              {reports.length} {reports.length === 1 ? 'Counselor' : 'Counselors'}
                            </span>
                          </div>

                          {reports.length === 0 ? (
                            <div className="text-xs text-[var(--text-muted)] py-2">
                              No counselors currently assigned under {tl.displayName}.
                            </div>
                          ) : (
                            <div className="divide-y divide-[var(--border-primary)]">
                              {reports.map((c) => {
                                const busy = busyActionKey === `team-assign:${c.uid}`;
                                return (
                                  <div
                                    key={c.uid}
                                    className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-medium text-[var(--text-primary)] truncate">
                                        {c.displayName}
                                      </div>
                                      <div className="font-mono text-[10px] text-[var(--text-muted)] truncate">
                                        {c.email} · {(c.centerNames ?? c.centerIds).join(', ')}
                                      </div>
                                    </div>
                                    {can('users.edit') && (
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        {compatibleLeads.length > 0 && (
                                          <select
                                            aria-label={`Reassign ${c.displayName} to another Team Lead`}
                                            disabled={busy}
                                            value=""
                                            onChange={(e) => {
                                              if (e.target.value) {
                                                void handleAssignTeamLeadAction(c, e.target.value);
                                              }
                                            }}
                                            className="ciq-input !h-7 !py-0 !text-[11px] w-auto"
                                          >
                                            <option value="">Reassign to...</option>
                                            {compatibleLeads
                                              .filter((cand) => {
                                                const candCenters = Array.isArray(cand.centerIds) ? cand.centerIds : [];
                                                const cCenters = Array.isArray(c.centerIds) ? c.centerIds : [];
                                                return candCenters.some((cid) => cCenters.includes(cid));
                                              })
                                              .map((cand) => (
                                                <option key={cand.uid} value={cand.uid}>
                                                  {cand.displayName}
                                                </option>
                                              ))}
                                          </select>
                                        )}
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() => void handleAssignTeamLeadAction(c, null)}
                                          className="ciq-btn-ghost !min-h-[28px] !px-2 !text-[11px]"
                                          style={{ color: 'var(--status-danger-text)' }}
                                        >
                                          Remove
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}

              {/* Unassigned Active Counselors */}
              <div className="ciq-card p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                    Unassigned Active Counselors
                  </h4>
                </div>
                {(() => {
                  const unassigned = activeCounselors.filter(
                    (c) =>
                      !c.teamLeadUid &&
                      (teamCenterFilter === 'all' || c.centerIds.includes(teamCenterFilter))
                  );
                  if (unassigned.length === 0) {
                    return (
                      <p className="text-xs text-[var(--text-muted)]">
                        All active counselors in the current filter already report to an active Team Lead.
                      </p>
                    );
                  }
                  return (
                    <div className="divide-y divide-[var(--border-primary)]">
                      {unassigned.map((c) => {
                        const cCenters = Array.isArray(c.centerIds) ? c.centerIds : [];
                        const eligibleLeadsForCounselor = activeTeamLeads.filter((tl) => {
                          const tlCenters = Array.isArray(tl.centerIds) ? tl.centerIds : [];
                          return (
                            (!c.institutionId || !tl.institutionId || tl.institutionId === c.institutionId) &&
                            tlCenters.some((cid) => cCenters.includes(cid))
                          );
                        });
                        const busy = busyActionKey === `team-assign:${c.uid}`;
                        return (
                          <div
                            key={c.uid}
                            className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-[var(--text-primary)] truncate">
                                {c.displayName}
                              </div>
                              <div className="font-mono text-[10px] text-[var(--text-muted)] truncate">
                                {c.email} · {(c.centerNames ?? c.centerIds).join(', ')}
                              </div>
                            </div>
                            {can('users.edit') && (
                              <div className="shrink-0">
                                {eligibleLeadsForCounselor.length > 0 ? (
                                  <select
                                    aria-label={`Assign ${c.displayName} to Team Lead`}
                                    disabled={busy}
                                    value=""
                                    onChange={(e) => {
                                      if (e.target.value) {
                                        void handleAssignTeamLeadAction(c, e.target.value);
                                      }
                                    }}
                                    className="ciq-input !h-8 !py-0 !text-[11px] w-auto"
                                  >
                                    <option value="">Assign Reporting Team Lead...</option>
                                    {eligibleLeadsForCounselor.map((tl) => (
                                      <option key={tl.uid} value={tl.uid}>
                                        {tl.displayName} ({(tl.centerNames ?? tl.centerIds).join(', ')})
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                    No compatible active Team Lead in center
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* 4. INSTITUTIONS */}
          {section === 'institutions' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--text-secondary)]">
                  Manage institution boundaries, active status, campuses, and assigned institution administrators.
                </p>
                {can('institutions.create') && (
                  <button
                    type="button"
                    onClick={() => setInstModalTarget({ open: true, item: null })}
                    className="ciq-btn-primary !min-h-[36px]"
                  >
                    <Plus className="w-4 h-4" />
                    <span>New Institution</span>
                  </button>
                )}
              </div>

              {institutions.length === 0 ? (
                <div className="ciq-card p-8 text-center text-xs text-[var(--text-secondary)] space-y-2">
                  <Building2 className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
                  <p>No institutions registered yet. Create one to enforce tenant boundaries across counselor accounts.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {institutions.map((inst) => (
                    <div key={inst.id} className="ciq-card p-4 space-y-3 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-mono text-sm font-bold text-[var(--text-primary)] truncate">
                            {inst.name}
                          </h3>
                          <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                            Code: {inst.code} · {inst.userCount} users
                          </div>
                        </div>
                        <StatusBadge status={inst.status} />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {inst.campuses.map((c) => (
                          <span
                            key={c}
                            className="font-mono text-[10px] px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                      {inst.contactEmail && (
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          Contact: {inst.contactEmail}
                        </div>
                      )}
                      {can('institutions.edit') && (
                        <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-primary)]">
                          <button
                            type="button"
                            onClick={() => setInstModalTarget({ open: true, item: inst })}
                            className="ciq-btn-secondary !min-h-[32px] !text-[11px]"
                          >
                            Edit Details
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void updateInstitutionRecord(inst.id, {
                                status: inst.status === 'active' ? 'inactive' : 'active',
                              }).then(() => {
                                onToast(
                                  inst.status === 'active'
                                    ? `Deactivated ${inst.name} (data preserved).`
                                    : `Activated ${inst.name}.`
                                );
                                void loadAll(true);
                              });
                            }}
                            className="ciq-btn-secondary !min-h-[32px] !text-[11px]"
                          >
                            {inst.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 5. INVITATIONS */}
          {section === 'invitations' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--text-secondary)]">
                  Single-use SHA-256 hashed invitation tokens bind email, role, and institution strictly server-side.
                </p>
                {can('users.create') && (
                  <button
                    type="button"
                    onClick={() => setShowAddUser(true)}
                    className="ciq-btn-primary !min-h-[36px]"
                  >
                    <Mail className="w-4 h-4" />
                    <span>Send Invitation</span>
                  </button>
                )}
              </div>

              {copiedInviteUrl && (
                <div
                  className="p-3 rounded-[8px] border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--status-success-bg)',
                    borderColor: 'var(--status-success-border)',
                    color: 'var(--status-success-text)',
                  }}
                >
                  <span className="font-mono break-all">Latest Invite Link: {copiedInviteUrl}</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(copiedInviteUrl);
                      onToast('Copied invitation link.');
                    }}
                    className="ciq-btn-secondary !min-h-[30px] shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </button>
                </div>
              )}

              <div className="ciq-card overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] font-mono text-[11px] text-[var(--text-secondary)]">
                      <th className="py-3 px-4">INVITEE</th>
                      <th className="py-3 px-3">ROLE</th>
                      <th className="py-3 px-3">INSTITUTION</th>
                      <th className="py-3 px-3">STATUS</th>
                      <th className="py-3 px-3">EXPIRES</th>
                      <th className="py-3 px-4 text-right">ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-primary)]">
                    {invitations.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-[var(--text-secondary)]">
                          No invitations issued yet.
                        </td>
                      </tr>
                    ) : (
                      invitations.map((inv) => (
                        <tr key={inv.id}>
                          <td className="py-3 px-4">
                            <div className="font-medium text-[var(--text-primary)]">{inv.name}</div>
                            <div className="font-mono text-[11px] text-[var(--text-secondary)]">{inv.email}</div>
                          </td>
                          <td className="py-3 px-3">
                            <RoleBadge role={inv.role} />
                          </td>
                          <td className="py-3 px-3 text-[var(--text-secondary)]">
                            {inv.institutionName ?? 'Platform'}
                          </td>
                          <td className="py-3 px-3">
                            <StatusBadge status={inv.status} />
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                            {formatAdminDate(inv.expiresAt)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {can('users.create') && inv.status !== 'accepted' && (
                                <button
                                  type="button"
                                  disabled={busyActionKey === `invite-resend:${inv.id}`}
                                  onClick={() => {
                                    const key = `invite-resend:${inv.id}`;
                                    if (busyActionKey === key) return;
                                    setBusyActionKey(key);
                                    void resendInvitationRecord(inv.id)
                                      .then((res) => {
                                        setCopiedInviteUrl(res.inviteUrl);
                                        void navigator.clipboard.writeText(res.inviteUrl);
                                        onToast('Regenerated fresh single-use invitation link.');
                                        void loadAll(true, ['invitations', 'overview']);
                                      })
                                      .catch((err) =>
                                        onToast(err instanceof Error ? err.message : 'Failed to resend invitation.')
                                      )
                                      .finally(() => setBusyActionKey((cur) => (cur === key ? null : cur)));
                                  }}
                                  className="ciq-btn-secondary !min-h-[30px] !px-2.5 !text-[11px]"
                                >
                                  Resend
                                </button>
                              )}
                              {can('users.edit') && inv.status === 'pending' && (
                                <button
                                  type="button"
                                  disabled={busyActionKey === `invite-revoke:${inv.id}`}
                                  onClick={() => {
                                    const key = `invite-revoke:${inv.id}`;
                                    if (busyActionKey === key) return;
                                    setBusyActionKey(key);
                                    void revokeInvitationRecord(inv.id)
                                      .then(() => {
                                        onToast(`Revoked invitation for ${inv.email}.`);
                                        void loadAll(true, ['invitations', 'overview']);
                                      })
                                      .catch((err) =>
                                        onToast(err instanceof Error ? err.message : 'Failed to revoke invitation.')
                                      )
                                      .finally(() => setBusyActionKey((cur) => (cur === key ? null : cur)));
                                  }}
                                  className="ciq-btn-ghost !min-h-[30px] !px-2.5 !text-[11px]"
                                  style={{ color: 'var(--status-danger-text)' }}
                                >
                                  Revoke
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. ACTIVITY LOGS */}
          {section === 'audit' && (
            <div className="space-y-4">
              <div className="ciq-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={auditQuery}
                    onChange={(e) => setAuditQuery(e.target.value)}
                    placeholder="Filter by action, actor email, target, or request ID..."
                    className="ciq-input w-full !pl-9"
                  />
                </div>
                <span className="font-mono text-[11px] text-[var(--text-secondary)] shrink-0">
                  {filteredAuditLogs.length} immutable events
                </span>
              </div>

              <div className="ciq-card divide-y divide-[var(--border-primary)]">
                {filteredAuditLogs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[var(--text-secondary)]">
                    No matching audit log events.
                  </div>
                ) : (
                  filteredAuditLogs.map((log) => {
                    const expanded = expandedAuditId === log.id;
                    return (
                      <div key={log.id} className="p-4 space-y-2 text-xs">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-[var(--text-primary)]">
                                {log.action}
                              </span>
                              <StatusBadge status={log.status === 'success' ? 'active' : 'revoked'} />
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-muted)]">
                                {log.targetType}: {log.targetLabel}
                              </span>
                            </div>
                            <div className="text-[var(--text-secondary)]">
                              Actor: <strong>{log.actorEmail}</strong> ({log.actorRole}) · Req ID:{' '}
                              <code className="text-[11px]">{log.requestId}</code>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-[11px] text-[var(--text-muted)]">
                              {formatAdminDate(log.timestamp)}
                            </span>
                            {(log.before || log.after) && (
                              <button
                                type="button"
                                onClick={() => setExpandedAuditId(expanded ? null : log.id)}
                                className="ciq-btn-secondary !min-h-[28px] !px-2 !text-[10px]"
                              >
                                {expanded ? 'Hide Diff' : 'Metadata'}
                              </button>
                            )}
                          </div>
                        </div>
                        {expanded && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                            <pre className="p-2.5 rounded-[8px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] font-mono text-[11px] overflow-x-auto">
                              {`BEFORE:\n${JSON.stringify(log.before, null, 2)}`}
                            </pre>
                            <pre className="p-2.5 rounded-[8px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] font-mono text-[11px] overflow-x-auto">
                              {`AFTER:\n${JSON.stringify(log.after, null, 2)}`}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* 7. SECURITY & PERMISSIONS */}
          {section === 'permissions' && (
            <div className="space-y-5">
              <div className="ciq-card p-4 sm:p-5 space-y-3">
                <h3 className="font-mono text-sm font-bold text-[var(--text-primary)]">
                  Role Hierarchy & Boundary Guarantees
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  {[
                    {
                      role: 'Super Admin',
                      desc: 'Full platform control across institutions, admin promotion/demotion, audit logs, and security policy.',
                    },
                    {
                      role: 'Admin',
                      desc: 'Institution-scoped governance over permitted user/analytics actions. Cannot elevate or demote Super Admins.',
                    },
                    {
                      role: 'Counselor',
                      desc: 'Accesses Live Co-Pilot, Recording Analyzer, Student Profiles, and Notepad. Zero admin route access.',
                    },
                    {
                      role: 'Viewer',
                      desc: 'Read-only authorized profile access with zero administrative or write privileges.',
                    },
                  ].map((item) => (
                    <div
                      key={item.role}
                      className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] space-y-1"
                    >
                      <div className="font-mono font-bold text-[var(--text-primary)]">{item.role}</div>
                      <p className="text-[var(--text-secondary)]">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              {session.role === 'super_admin' && (
                <div className="ciq-card p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="font-mono text-sm font-bold text-[var(--text-primary)]">
                        Granular Permission Matrix (Ordinary Admins)
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Super Admins automatically hold all 15 capabilities. Select an ordinary Admin below to customize allowed operations.
                      </p>
                    </div>
                    {ordinaryAdminAccounts.length > 0 && (
                      <select
                        value={selectedAdminUidForPerms}
                        onChange={(e) => {
                          const uid = e.target.value;
                          setSelectedAdminUidForPerms(uid);
                          const target = ordinaryAdminAccounts.find((a) => a.uid === uid);
                          if (target) setDraftPerms(target.permissions);
                        }}
                        className="ciq-input min-w-[240px]"
                      >
                        {ordinaryAdminAccounts.map((adm) => (
                          <option key={adm.uid} value={adm.uid}>
                            {adm.displayName} ({adm.email})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {ordinaryAdminAccounts.length === 0 ? (
                    <div className="p-4 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-xs text-[var(--text-secondary)]">
                      No ordinary Admin accounts exist yet. Use <strong>Admin Management</strong> or <strong>User Management → Make Admin</strong> to appoint one.
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {ADMIN_PERMISSION_META.map((meta) => {
                          const checked = draftPerms.includes(meta.key);
                          return (
                            <label
                              key={meta.key}
                              className={`flex items-start gap-2.5 p-3 rounded-[8px] border cursor-pointer text-xs ${
                                checked
                                  ? 'border-[var(--btn-primary-bg)] bg-[var(--bg-nav-active)]'
                                  : 'border-[var(--border-primary)] bg-[var(--bg-secondary)]'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setDraftPerms((prev) =>
                                    prev.includes(meta.key)
                                      ? prev.filter((p) => p !== meta.key)
                                      : [...prev, meta.key]
                                  )
                                }
                                className="mt-0.5"
                              />
                              <div className="min-w-0">
                                <div className="font-mono text-[11px] font-bold text-[var(--text-primary)]">
                                  {meta.label}
                                </div>
                                <div className="text-[11px] text-[var(--text-secondary)]">
                                  {meta.description}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={savingPerms}
                          onClick={() => void handleSavePermissions()}
                          className="ciq-btn-primary"
                        >
                          {savingPerms ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                          <span>Save Admin Permissions</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 8. SETTINGS */}
          {section === 'settings' && settingsDraft && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <form onSubmit={handleSaveSettings} className="ciq-card p-4 sm:p-5 space-y-4 lg:col-span-2 text-xs">
                <h3 className="font-mono text-sm font-bold text-[var(--text-primary)]">
                  Platform Security Controls
                </h3>

                <label className="flex items-start gap-2.5 p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsDraft.requireEmailVerifiedForPrivilege}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        requireEmailVerifiedForPrivilege: e.target.checked,
                      })
                    }
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-mono font-bold text-[var(--text-primary)]">
                      Require Verified Email for Privileged & Invited Accounts
                    </div>
                    <p className="text-[var(--text-secondary)]">
                      Prevents promotion or invitation acceptance unless Firebase Auth marks the user&apos;s email verified.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsDraft.allowPublicSignup}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        allowPublicSignup: e.target.checked,
                      })
                    }
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-mono font-bold text-[var(--text-primary)]">
                      Allow Public Self-Registration
                    </div>
                    <p className="text-[var(--text-secondary)]">
                      Track policy state alongside <code>VITE_PUBLIC_SIGNUP_ENABLED</code> for invite-only rollouts.
                    </p>
                  </div>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                      SENSITIVE ACTION REAUTH WINDOW (MINUTES)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={120}
                      value={settingsDraft.reauthWindowMinutes}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          reauthWindowMinutes: Number(e.target.value) || 30,
                        })
                      }
                      className="ciq-input w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                      APPROVED INSTITUTIONAL DOMAINS
                    </label>
                    <input
                      type="text"
                      value={allowedDomainsText}
                      onChange={(e) => setAllowedDomainsText(e.target.value)}
                      placeholder="pwioi.com, institution.edu"
                      className="ciq-input w-full"
                    />
                  </div>
                </div>

                {securitySettings?.updatedAt && (
                  <div className="font-mono text-[11px] text-[var(--text-muted)]">
                    Last updated {formatAdminDate(securitySettings.updatedAt)} by {securitySettings.updatedBy}
                  </div>
                )}

                {session.role === 'super_admin' && (
                  <div className="flex justify-end">
                    <button type="submit" disabled={savingSettings} className="ciq-btn-primary">
                      {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
                      <span>Save Security Policy</span>
                    </button>
                  </div>
                )}
              </form>

              <div className="ciq-card p-4 sm:p-5 space-y-3 text-xs">
                <div className="font-mono text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Lock className="w-4 h-4 shrink-0" />
                  INITIAL SUPER ADMIN RECOVERY
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  The initial Super Admin account (<code>syedd924@gmail.com</code>) is locked against accidental demotion, disabling, or deletion from the dashboard, and the last remaining Super Admin cannot be removed.
                </p>
                <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] space-y-1">
                  <div className="font-mono text-[11px] font-bold text-[var(--text-primary)]">
                    CLI Provisioning / Recovery
                  </div>
                  <code className="block font-mono text-[11px] break-all text-[var(--text-secondary)]">
                    npx tsx scripts/provision-super-admin.ts
                  </code>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Modals & Drawers */}
      {detailUser && <UserDetailDrawer user={detailUser} onClose={() => setDetailUser(null)} />}

      {showAddUser && (
        <AddUserModal
          institutions={institutions}
          centers={centers}
          teamLeads={activeTeamLeads}
          actorRole={session.role}
          actorInstitutionId={session.institutionId}
          actorCenterIds={session.centerIds}
          onClose={() => setShowAddUser(false)}
          onSubmit={async (payload) => {
            const res = await createManagedUserOrInvite(payload);
            onToast('Staff user provisioned and activation workflow prepared.');
            await loadAll(true, ['users', 'invitations', 'overview']);
            return res;
          }}
        />
      )}

      {editUserTarget && (
        <EditUserModal
          user={editUserTarget}
          institutions={institutions}
          centers={centers}
          teamLeads={activeTeamLeads}
          actorRole={session.role}
          onClose={() => setEditUserTarget(null)}
          onSubmit={async (patch) => {
            await updateManagedUser(editUserTarget.uid, patch);
            onToast(`Updated ${editUserTarget.email}.`);
            await loadAll(true, ['users', 'overview']);
          }}
        />
      )}

      {centerModalTarget.open && (
        <CenterModal
          initial={centerModalTarget.item}
          onClose={() => setCenterModalTarget({ open: false, item: null })}
          onSubmit={async (payload) => {
            if (centerModalTarget.item) {
              await updateCenter(centerModalTarget.item.id, payload);
              onToast(`Updated center ${payload.name}.`);
            } else {
              await createCenter(payload);
              onToast(`Created center ${payload.name} (${payload.code}).`);
            }
            await loadAll(true, ['centers', 'overview']);
          }}
        />
      )}

      {promoteTarget && (
        <PromoteAdminModal
          user={promoteTarget}
          institutions={institutions}
          onClose={() => setPromoteTarget(null)}
          onConfirm={async (payload) => {
            await runWithReauthHandling(async () => {
              await promoteUserAdmin(promoteTarget.uid, payload);
              onToast(`Promoted ${promoteTarget.email} to ${payload.role}.`);
              setPromoteCandidateUid('');
              await loadAll(true, ['users', 'overview']);
            });
          }}
        />
      )}

      {demoteTarget && (
        <DemoteAdminModal
          user={demoteTarget}
          onClose={() => setDemoteTarget(null)}
          onConfirm={async (payload) => {
            await runWithReauthHandling(async () => {
              await demoteUserAdmin(demoteTarget.uid, payload);
              onToast(`Removed admin access from ${demoteTarget.email}.`);
              await loadAll(true, ['users', 'overview']);
            });
          }}
        />
      )}

      {deleteTarget && (
        <DeleteUserModal
          user={deleteTarget}
          activeUsers={users}
          onClose={() => setDeleteTarget(null)}
          onConfirm={async (payload) => {
            await runWithReauthHandling(async () => {
              const res = await deleteManagedUser(deleteTarget.uid, payload);
              onToast(
                `Removed login for ${deleteTarget.email}. Student records preserved (${res.reassignedDocuments} reassigned).`
              );
              await loadAll(true, ['users', 'overview']);
            });
          }}
        />
      )}

      {disableConfirmTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="ciq-card-elevated max-w-md w-full p-5 space-y-4 text-xs">
            <h3 className="font-mono text-sm font-bold text-[var(--text-primary)]">
              {disableConfirmTarget.status === 'active'
                ? 'Disable User Account'
                : 'Re-enable User Account'}
            </h3>
            <p className="text-[var(--text-secondary)]">
              {disableConfirmTarget.status === 'active' ? (
                <>
                  Disabling <strong>{disableConfirmTarget.email}</strong> blocks future sign-ins, revokes all active refresh tokens, and stops API access immediately.
                </>
              ) : (
                <>
                  Re-enabling <strong>{disableConfirmTarget.email}</strong> restores their sign-in access.
                </>
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={disableBusy}
                onClick={() => setDisableConfirmTarget(null)}
                className="ciq-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={disableBusy}
                onClick={() => void handleConfirmDisableToggle()}
                className="ciq-btn-primary"
              >
                {disableBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {disableConfirmTarget.status === 'active' ? 'Confirm Disable' : 'Confirm Enable'}
              </button>
            </div>
          </div>
        </div>
      )}

      {instModalTarget.open && (
        <InstitutionModal
          initial={instModalTarget.item}
          adminCandidates={adminUsers}
          onClose={() => setInstModalTarget({ open: false, item: null })}
          onSubmit={async (payload) => {
            if (instModalTarget.item) {
              await updateInstitutionRecord(instModalTarget.item.id, payload);
              onToast(`Updated institution ${payload.name}.`);
            } else {
              await createInstitutionRecord(payload);
              onToast(`Created institution ${payload.name}.`);
            }
            await loadAll(true, ['institutions', 'overview']);
          }}
        />
      )}

      {reauthRetryFn && (
        <ReauthModal
          onClose={() => setReauthRetryFn(null)}
          onSuccess={() => {
            const fn = reauthRetryFn;
            setReauthRetryFn(null);
            void fn().catch((err) =>
              onToast(err instanceof Error ? err.message : 'Action failed after reauthentication.')
            );
          }}
        />
      )}
    </div>
  );
}
