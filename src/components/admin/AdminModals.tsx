import { useState, type FormEvent } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { auth, googleProvider } from '../../lib/firebase';
import {
  ADMIN_PERMISSION_META,
  type AdminPermission,
  type InstitutionRecord,
  type ManagedUser,
  type PlatformRole,
} from '../../types/admin';
import { formatAdminDate, RoleBadge, StatusBadge } from './AdminBadges';

const ADMIN_DEFAULT_PERMS: AdminPermission[] = [
  'users.view',
  'users.create',
  'users.edit',
  'users.disable',
  'institutions.view',
  'analytics.view',
  'audit_logs.view',
];

function ModalShell({
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`ciq-card-elevated w-full ${maxWidth} max-h-[92dvh] flex flex-col overflow-hidden my-auto`}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-primary)] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-mono text-sm font-bold text-[var(--text-primary)]">{title}</h3>
            {subtitle && (
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 [overflow-wrap:anywhere]">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="ciq-btn-ghost !min-h-[32px] !px-2 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 sm:p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ReauthModal({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const user = auth?.currentUser;
  const usesPasswordProvider = user?.providerData.some((p) => p.providerId === 'password');

  const handleGoogleReauth = async () => {
    if (!user || !googleProvider) return;
    setBusy(true);
    setError(null);
    try {
      await reauthenticateWithPopup(user, googleProvider);
      await user.getIdToken(true);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google reauthentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReauth = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !user.email) return;
    setBusy(true);
    setError(null);
    try {
      const cred = EmailAuthProvider.credential(user.email, password);
      await reauthenticateWithCredential(user, cred);
      await user.getIdToken(true);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title="Confirm Identity (Reauthentication Required)"
      subtitle="Privileged changes require a recent Firebase verification session."
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
          <KeyRound className="w-4 h-4 text-[var(--text-primary)] shrink-0 mt-0.5" />
          <span>
            Confirm your session for <strong className="text-[var(--text-primary)]">{user?.email}</strong> before retrying the privileged action.
          </span>
        </div>

        {error && (
          <div
            className="p-3 rounded-[8px] border text-xs"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            {error}
          </div>
        )}

        {googleProvider && (
          <button
            type="button"
            onClick={handleGoogleReauth}
            disabled={busy}
            className="ciq-btn-primary w-full"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            <span>Reauthenticate with Google</span>
          </button>
        )}

        {usesPasswordProvider && (
          <form onSubmit={handlePasswordReauth} className="space-y-3 pt-2 border-t border-[var(--border-primary)]">
            <div className="space-y-1">
              <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                CURRENT PASSWORD
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="ciq-input w-full"
                placeholder="Enter password to confirm"
              />
            </div>
            <button type="submit" disabled={busy} className="ciq-btn-secondary w-full">
              Verify Password
            </button>
          </form>
        )}
      </div>
    </ModalShell>
  );
}

export function AddUserModal({
  institutions,
  actorRole,
  actorInstitutionId,
  onClose,
  onSubmit,
}: {
  institutions: InstitutionRecord[];
  actorRole: PlatformRole;
  actorInstitutionId: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    email: string;
    institutionId: string | null;
    role: PlatformRole;
    permissions?: AdminPermission[];
    provisionMethod: 'invite' | 'direct';
  }) => Promise<{ inviteUrl: string | null }>;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [institutionId, setInstitutionId] = useState<string>(actorInstitutionId ?? '');
  const [role, setRole] = useState<PlatformRole>('counselor');
  const [provisionMethod, setProvisionMethod] = useState<'invite' | 'direct'>('invite');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await onSubmit({
        name: name.trim(),
        email: email.trim(),
        institutionId: institutionId || null,
        role,
        provisionMethod,
      });
      setGeneratedLink(res.inviteUrl ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to provision user.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title="Provision or Invite User"
      subtitle="Issues a cryptographically signed single-use onboarding link—never stores plaintext passwords."
      onClose={onClose}
    >
      {generatedLink ? (
        <div className="space-y-4">
          <div
            className="p-3.5 rounded-[8px] border text-xs space-y-2"
            style={{
              backgroundColor: 'var(--status-success-bg)',
              borderColor: 'var(--status-success-border)',
              color: 'var(--status-success-text)',
            }}
          >
            <p className="font-mono font-bold">
              {provisionMethod === 'invite'
                ? 'Invitation created and logged'
                : 'Account created with password-setup link'}
            </p>
            <p>
              Share this single-use link securely with <strong>{email}</strong>. Role and institution assignments are cryptographically enforced server-side.
            </p>
          </div>
          <div className="space-y-1.5">
            <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              SINGLE-USE LINK
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={generatedLink}
                className="ciq-input flex-1 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(generatedLink);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="ciq-btn-secondary shrink-0"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
          <div className="flex justify-end pt-2">
            <button type="button" onClick={onClose} className="ciq-btn-primary">
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {error && (
            <div
              className="p-3 rounded-[8px] border text-xs"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger-border)',
                color: 'var(--status-danger-text)',
              }}
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                FULL NAME
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="ciq-input w-full"
                placeholder="Aarav Kulkarni"
              />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                EMAIL ADDRESS
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="ciq-input w-full"
                placeholder="counselor@institution.edu"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                INSTITUTION
              </label>
              <select
                value={institutionId}
                disabled={actorRole !== 'super_admin' && Boolean(actorInstitutionId)}
                onChange={(e) => setInstitutionId(e.target.value)}
                className="ciq-input w-full"
              >
                <option value="">Platform-wide / Unassigned</option>
                {institutions.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name} ({inst.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                ASSIGNED ROLE
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as PlatformRole)}
                className="ciq-input w-full"
              >
                <option value="counselor">Counselor</option>
                <option value="viewer">Viewer (Read-only)</option>
                {actorRole === 'super_admin' && <option value="admin">Admin</option>}
                {actorRole === 'super_admin' && <option value="super_admin">Super Admin</option>}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              PROVISIONING FLOW
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setProvisionMethod('invite')}
                className={`p-3 rounded-[8px] border text-left transition-colors ${
                  provisionMethod === 'invite'
                    ? 'border-[var(--btn-primary-bg)] bg-[var(--bg-nav-active)]'
                    : 'border-[var(--border-primary)] bg-[var(--bg-secondary)]'
                }`}
              >
                <div className="font-mono text-xs font-bold text-[var(--text-primary)]">
                  Secure Invitation Link
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  User signs up / verifies email and claims role on acceptance.
                </div>
              </button>
              <button
                type="button"
                onClick={() => setProvisionMethod('direct')}
                className={`p-3 rounded-[8px] border text-left transition-colors ${
                  provisionMethod === 'direct'
                    ? 'border-[var(--btn-primary-bg)] bg-[var(--bg-nav-active)]'
                    : 'border-[var(--border-primary)] bg-[var(--bg-secondary)]'
                }`}
              >
                <div className="font-mono text-xs font-bold text-[var(--text-primary)]">
                  Direct Admin Provision
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  Pre-creates Firebase Auth user with a Firebase password-setup link.
                </div>
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="ciq-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="ciq-btn-primary">
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              <span>{provisionMethod === 'invite' ? 'Generate Invite Link' : 'Provision Account'}</span>
            </button>
          </div>
        </form>
      )}
    </ModalShell>
  );
}

export function EditUserModal({
  user,
  institutions,
  actorRole,
  onClose,
  onSubmit,
}: {
  user: ManagedUser;
  institutions: InstitutionRecord[];
  actorRole: PlatformRole;
  onClose: () => void;
  onSubmit: (patch: {
    displayName: string;
    institutionId: string | null;
    role: PlatformRole;
    status: 'active' | 'disabled';
  }) => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [institutionId, setInstitutionId] = useState(user.institutionId ?? '');
  const [role, setRole] = useState<PlatformRole>(user.role);
  const [status, setStatus] = useState<'active' | 'disabled'>(
    user.status === 'disabled' ? 'disabled' : 'active'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        displayName: displayName.trim(),
        institutionId: institutionId || null,
        role,
        status,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title="Edit User Account"
      subtitle={`${user.email} · UID ${user.uid.slice(0, 12)}...`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div
            className="p-3 rounded-[8px] border text-xs"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            {error}
          </div>
        )}

        <div className="space-y-1">
          <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
            DISPLAY NAME
          </label>
          <input
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="ciq-input w-full"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              INSTITUTION
            </label>
            <select
              value={institutionId}
              disabled={actorRole !== 'super_admin'}
              onChange={(e) => setInstitutionId(e.target.value)}
              className="ciq-input w-full"
            >
              <option value="">Platform-wide / Unassigned</option>
              {institutions.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.name} ({inst.code})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              ROLE
            </label>
            <select
              value={role}
              disabled={user.isProtectedInitialSuperAdmin || actorRole !== 'super_admin'}
              onChange={(e) => setRole(e.target.value as PlatformRole)}
              className="ciq-input w-full"
            >
              <option value="counselor">Counselor</option>
              <option value="viewer">Viewer</option>
              {actorRole === 'super_admin' && <option value="admin">Admin</option>}
              {actorRole === 'super_admin' && <option value="super_admin">Super Admin</option>}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
            ACCOUNT STATUS
          </label>
          <select
            value={status}
            disabled={user.isProtectedInitialSuperAdmin}
            onChange={(e) => setStatus(e.target.value as 'active' | 'disabled')}
            className="ciq-input w-full"
          >
            <option value="active">Active</option>
            <option value="disabled">Disabled (Revoke Tokens)</option>
          </select>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="ciq-btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="ciq-btn-primary">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Save Changes</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function PromoteAdminModal({
  user,
  institutions,
  onClose,
  onConfirm,
}: {
  user: ManagedUser;
  institutions: InstitutionRecord[];
  onClose: () => void;
  onConfirm: (payload: {
    role: 'admin' | 'super_admin';
    permissions: AdminPermission[];
    institutionId: string | null;
    reason: string;
  }) => Promise<void>;
}) {
  const [role, setRole] = useState<'admin' | 'super_admin'>('admin');
  const [permissions, setPermissions] = useState<AdminPermission[]>(ADMIN_DEFAULT_PERMS);
  const [institutionId, setInstitutionId] = useState<string>(user.institutionId ?? '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const togglePerm = (perm: AdminPermission) => {
    setPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onConfirm({
        role,
        permissions,
        institutionId: institutionId || null,
        reason: reason.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Promotion failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title="Make Admin — Elevate Privileges"
      subtitle="Assigns Firebase custom claims and forces token renewal for administrative access."
      onClose={onClose}
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-mono text-xs font-bold text-[var(--text-primary)] truncate">
              {user.displayName}
            </div>
            <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
              {user.email}
            </div>
          </div>
          <RoleBadge role={user.role} isProtected={user.isProtectedInitialSuperAdmin} />
        </div>

        {!user.emailVerified && (
          <div
            className="p-3 rounded-[8px] border text-xs"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            This account&apos;s email is unverified. Users must verify their email before holding administrator privileges.
          </div>
        )}

        {error && (
          <div
            className="p-3 rounded-[8px] border text-xs"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              TARGET ADMIN ROLE
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'admin' | 'super_admin')}
              className="ciq-input w-full"
            >
              <option value="admin">Admin (Scoped Permissions)</option>
              <option value="super_admin">Super Admin (Full Platform Control)</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              INSTITUTION SCOPE
            </label>
            <select
              value={institutionId}
              onChange={(e) => setInstitutionId(e.target.value)}
              className="ciq-input w-full"
            >
              <option value="">All Institutions (Platform Scope)</option>
              {institutions.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.name} ({inst.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        {role === 'admin' && (
          <div className="space-y-2">
            <div className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              GRANTED PERMISSIONS ({permissions.length} SELECTED)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
              {ADMIN_PERMISSION_META.filter(
                (p) => p.key !== 'admins.promote' && p.key !== 'admins.demote' && p.key !== 'settings.manage'
              ).map((meta) => (
                <label
                  key={meta.key}
                  className="flex items-start gap-2 p-2 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] cursor-pointer text-xs"
                >
                  <input
                    type="checkbox"
                    checked={permissions.includes(meta.key)}
                    onChange={() => togglePerm(meta.key)}
                    className="mt-0.5"
                  />
                  <span className="min-w-0">
                    <span className="font-mono text-[11px] font-bold text-[var(--text-primary)] block">
                      {meta.label}
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {meta.description}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1">
          <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
            AUDIT REASON (OPTIONAL)
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Appointed admissions lead for Bengaluru campus"
            className="ciq-input w-full"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="ciq-btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !user.emailVerified}
            className="ciq-btn-primary"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            <span>Confirm Make Admin</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function DemoteAdminModal({
  user,
  onClose,
  onConfirm,
}: {
  user: ManagedUser;
  onClose: () => void;
  onConfirm: (payload: {
    nextRole: 'counselor' | 'viewer';
    revokeTokens: boolean;
    reason: string;
  }) => Promise<void>;
}) {
  const [nextRole, setNextRole] = useState<'counselor' | 'viewer'>('counselor');
  const [revokeTokens, setRevokeTokens] = useState(true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onConfirm({ nextRole, revokeTokens, reason: reason.trim() });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demotion failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title="Remove Admin Access"
      subtitle="Revokes administrative custom claims while preserving the counselor workspace."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div
          className="p-3 rounded-[8px] border text-xs flex items-start gap-2.5"
          style={{
            backgroundColor: 'var(--status-warning-bg)',
            borderColor: 'var(--status-warning-border)',
            color: 'var(--status-warning-text)',
          }}
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            Removing admin access from <strong>{user.email}</strong> immediately blocks all{' '}
            <code>/api/admin/*</code> access while keeping their ordinary account active.
          </div>
        </div>

        {error && (
          <div
            className="p-3 rounded-[8px] border text-xs"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            {error}
          </div>
        )}

        <div className="space-y-1">
          <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
            NEW STANDARD ROLE
          </label>
          <select
            value={nextRole}
            onChange={(e) => setNextRole(e.target.value as 'counselor' | 'viewer')}
            className="ciq-input w-full"
          >
            <option value="counselor">Counselor (Normal workspace access)</option>
            <option value="viewer">Viewer (Read-only)</option>
          </select>
        </div>

        <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
          <input
            type="checkbox"
            checked={revokeTokens}
            onChange={(e) => setRevokeTokens(e.target.checked)}
          />
          <span>Revoke active refresh tokens immediately (recommended)</span>
        </label>

        <div className="space-y-1">
          <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
            AUDIT REASON (OPTIONAL)
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Role rotation completed"
            className="ciq-input w-full"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="ciq-btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="ciq-btn-primary">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Remove Admin Access</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function DeleteUserModal({
  user,
  activeUsers,
  onClose,
  onConfirm,
}: {
  user: ManagedUser;
  activeUsers: ManagedUser[];
  onClose: () => void;
  onConfirm: (payload: { confirmEmail: string; reassignToUid: string | null }) => Promise<void>;
}) {
  const [confirmEmail, setConfirmEmail] = useState('');
  const [reassignToUid, setReassignToUid] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const candidates = activeUsers.filter((u) => u.uid !== user.uid && u.status === 'active');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onConfirm({
        confirmEmail: confirmEmail.trim(),
        reassignToUid: reassignToUid || null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account deletion failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title="Permanently Delete User Login"
      subtitle="Removes Firebase Authentication access while preserving associated student records."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div
          className="p-3.5 rounded-[8px] border text-xs space-y-1.5"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger-border)',
            color: 'var(--status-danger-text)',
          }}
        >
          <div className="font-mono font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            DATA RETENTION GUARANTEE
          </div>
          <p>
            Deleting <strong>{user.email}</strong> permanently removes their Firebase sign-in credentials.
            Associated student profiles, counselor notes, call analyses, and notifications are{' '}
            <strong>never automatically deleted</strong> and remain preserved (and can be reassigned below).
          </p>
        </div>

        {error && (
          <div
            className="p-3 rounded-[8px] border text-xs"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            {error}
          </div>
        )}

        <div className="space-y-1">
          <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
            REASSIGN STUDENT & CALL RECORDS TO (OPTIONAL)
          </label>
          <select
            value={reassignToUid}
            onChange={(e) => setReassignToUid(e.target.value)}
            className="ciq-input w-full"
          >
            <option value="">Retain archived under original UID (no transfer)</option>
            {candidates.map((c) => (
              <option key={c.uid} value={c.uid}>
                {c.displayName} ({c.email})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
            TYPE USER EMAIL TO CONFIRM ({user.email})
          </label>
          <input
            type="email"
            required
            value={confirmEmail}
            onChange={(e) => setConfirmEmail(e.target.value)}
            placeholder={user.email}
            className="ciq-input w-full"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="ciq-btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()}
            className="ciq-btn-primary"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Delete Login & Preserve Records</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function InstitutionModal({
  initial,
  adminCandidates,
  onClose,
  onSubmit,
}: {
  initial: InstitutionRecord | null;
  adminCandidates: ManagedUser[];
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    code: string;
    campuses: string[];
    contactEmail: string;
    adminUids: string[];
  }) => Promise<void>;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [code, setCode] = useState(initial?.code ?? '');
  const [campusesRaw, setCampusesRaw] = useState(
    initial?.campuses.join(', ') ?? 'Bengaluru, Lucknow, Noida, Pune'
  );
  const [contactEmail, setContactEmail] = useState(initial?.contactEmail ?? '');
  const [adminUids, setAdminUids] = useState<string[]>(initial?.adminUids ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAdminUid = (uid: string) => {
    setAdminUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const campuses = campusesRaw
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      await onSubmit({
        name: name.trim(),
        code: code.trim().toUpperCase(),
        campuses: campuses.length > 0 ? campuses : ['Main Campus'],
        contactEmail: contactEmail.trim(),
        adminUids,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save institution.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title={initial ? 'Edit Institution' : 'Create Institution'}
      subtitle="Strict tenant isolation ensures counselors only access their assigned institution."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div
            className="p-3 rounded-[8px] border text-xs"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              INSTITUTION NAME
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="PW Institute of Innovation"
              className="ciq-input w-full"
            />
          </div>
          <div className="space-y-1">
            <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              CODE
            </label>
            <input
              type="text"
              required
              disabled={Boolean(initial)}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="PWIOI"
              className="ciq-input w-full uppercase"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
            CAMPUSES (COMMA SEPARATED)
          </label>
          <input
            type="text"
            value={campusesRaw}
            onChange={(e) => setCampusesRaw(e.target.value)}
            className="ciq-input w-full"
          />
        </div>

        <div className="space-y-1">
          <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
            CONTACT EMAIL
          </label>
          <input
            type="email"
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            placeholder="admissions@institution.edu"
            className="ciq-input w-full"
          />
        </div>

        {adminCandidates.length > 0 && (
          <div className="space-y-1.5">
            <label className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              ASSIGNED INSTITUTION ADMINS
            </label>
            <div className="max-h-32 overflow-y-auto space-y-1 border border-[var(--border-primary)] rounded-[8px] p-2 bg-[var(--bg-secondary)]">
              {adminCandidates.map((adm) => (
                <label key={adm.uid} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adminUids.includes(adm.uid)}
                    onChange={() => toggleAdminUid(adm.uid)}
                  />
                  <span className="truncate">
                    {adm.displayName} ({adm.email})
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="ciq-btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="ciq-btn-primary">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{initial ? 'Save Changes' : 'Create Institution'}</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function UserDetailDrawer({
  user,
  onClose,
}: {
  user: ManagedUser;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex justify-end" role="dialog" aria-modal="true">
      <div className="w-full max-w-md bg-[var(--bg-card)] border-l border-[var(--border-primary)] h-full flex flex-col shadow-[var(--shadow-elevated)]">
        <div className="px-5 py-4 border-b border-[var(--border-primary)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-mono text-sm font-bold text-[var(--text-primary)] truncate">
              {user.displayName}
            </h3>
            <p className="font-mono text-[11px] text-[var(--text-secondary)] truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close user detail drawer"
            className="ciq-btn-ghost !min-h-[32px] !px-2"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-5 overflow-y-auto flex-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <RoleBadge role={user.role} isProtected={user.isProtectedInitialSuperAdmin} />
            <StatusBadge status={user.status} />
            <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-secondary)]">
              {user.emailVerified ? 'Email Verified' : 'Unverified'}
            </span>
          </div>

          {user.isProtectedInitialSuperAdmin && (
            <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] flex items-start gap-2">
              <Lock className="w-4 h-4 text-[var(--text-primary)] shrink-0 mt-0.5" />
              <span className="text-[var(--text-secondary)]">
                Protected initial Super Admin account. Cannot be demoted, disabled, or removed via ordinary admin controls.
              </span>
            </div>
          )}

          <dl className="grid grid-cols-1 gap-3 border-t border-[var(--border-primary)] pt-4">
            <div>
              <dt className="font-mono text-[10px] font-bold text-[var(--text-muted)] uppercase">Firebase UID</dt>
              <dd className="font-mono text-[var(--text-primary)] break-all mt-0.5">{user.uid}</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] font-bold text-[var(--text-muted)] uppercase">Institution</dt>
              <dd className="text-[var(--text-primary)] mt-0.5">
                {user.institutionName || 'Platform-wide / Unassigned'}
              </dd>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <dt className="font-mono text-[10px] font-bold text-[var(--text-muted)] uppercase">Created</dt>
                <dd className="text-[var(--text-primary)] mt-0.5">{formatAdminDate(user.createdAt)}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] font-bold text-[var(--text-muted)] uppercase">Last Sign-In</dt>
                <dd className="text-[var(--text-primary)] mt-0.5">{formatAdminDate(user.lastSignInAt)}</dd>
              </div>
            </div>
            {user.studentCount !== undefined && (
              <div>
                <dt className="font-mono text-[10px] font-bold text-[var(--text-muted)] uppercase">
                  Associated Student Records
                </dt>
                <dd className="font-mono font-bold text-[var(--text-primary)] mt-0.5">
                  {user.studentCount}
                </dd>
              </div>
            )}
          </dl>

          <div className="border-t border-[var(--border-primary)] pt-4 space-y-2">
            <div className="font-mono text-[10px] font-bold text-[var(--text-muted)] uppercase">
              Effective Permissions ({user.permissions.length})
            </div>
            {user.permissions.length === 0 ? (
              <p className="text-[var(--text-secondary)]">
                Standard workspace access only (no administrative permissions).
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {user.permissions.map((perm) => (
                  <span
                    key={perm}
                    className="font-mono text-[10px] px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]"
                  >
                    {perm}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
