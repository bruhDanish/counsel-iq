import { useState, type FormEvent } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendEmailVerification,
  updatePassword,
} from 'firebase/auth';
import {
  AlertCircle,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { completeAccountActivation } from '../services/adminApi';
import type { AuthSessionInfo } from '../types/admin';
import ThemeToggle from './ThemeToggle';

export type AuthFlowState =
  | 'initializing'
  | 'unauthenticated'
  | 'authenticated'
  | 'loading_profile'
  | 'password_change_required'
  | 'onboarding_required'
  | 'pending_approval'
  | 'authorized'
  | 'access_denied'
  | 'error';

interface StatusCardProps {
  title: string;
  subtitle: string;
  children?: React.ReactNode;
}

function AuthStatusShell({ title, subtitle, children }: StatusCardProps) {
  return (
    <div className="min-h-[100dvh] bg-[var(--bg-main)] text-[var(--text-primary)] flex items-center justify-center p-4 sm:p-6">
      <div className="ciq-card max-w-md w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-primary)] flex items-center justify-between gap-3 bg-[var(--bg-secondary)]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-base font-bold tracking-tight text-[var(--text-primary)]">
              CounselIQ
            </span>
            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-primary)]">
              AI
            </span>
          </div>
          <ThemeToggle />
        </div>
        <div className="p-5 sm:p-6 space-y-4">
          <div className="space-y-1">
            <h1 className="font-mono text-base font-bold text-[var(--text-primary)]">{title}</h1>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{subtitle}</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

export function AuthLoadingScreen({ message }: { message: string }) {
  return (
    <AuthStatusShell
      title="CounselIQ Workspace"
      subtitle={message}
    >
      <div className="p-4 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] flex items-center gap-3 text-xs text-[var(--text-primary)]">
        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        <span className="font-mono">{message}</span>
      </div>
    </AuthStatusShell>
  );
}

export function OnboardingRequiredScreen({
  email,
  emailVerified,
  hasInviteToken,
  onOpenInviteAccept,
  onRetry,
  onSignOut,
}: {
  email: string;
  emailVerified: boolean;
  hasInviteToken: boolean;
  onOpenInviteAccept?: () => void;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleResendVerification = async () => {
    if (!auth?.currentUser) return;
    setSending(true);
    setNotice(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setNotice('Verification email sent. Check your inbox, then click Refresh Status.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to send verification email.');
    } finally {
      setSending(false);
    }
  };

  return (
    <AuthStatusShell
      title="Complete Account Setup"
      subtitle={`Signed in as ${email || 'authenticated user'}.`}
    >
      <div className="p-3.5 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-xs space-y-2">
        <div className="flex items-center gap-2 font-mono font-bold text-[var(--text-primary)]">
          <UserCheck className="w-4 h-4 shrink-0" />
          <span>First-Time Account Onboarding</span>
        </div>
        {!emailVerified && (
          <p className="text-[var(--text-secondary)]">
            Verify your email address to activate your institutional counselor profile or accept an invitation.
          </p>
        )}
        {hasInviteToken && (
          <p className="text-[var(--text-secondary)]">
            You have a pending workspace invitation ready to claim once your email is verified.
          </p>
        )}
      </div>

      {notice && (
        <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-xs text-[var(--text-primary)]">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {hasInviteToken && onOpenInviteAccept && (
          <button type="button" onClick={onOpenInviteAccept} className="ciq-btn-primary w-full">
            <MailCheck className="w-4 h-4 shrink-0" />
            <span>Accept Invitation</span>
          </button>
        )}
        {!emailVerified && (
          <button
            type="button"
            disabled={sending}
            onClick={() => void handleResendVerification()}
            className="ciq-btn-secondary flex-1"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <MailCheck className="w-4 h-4" />}
            <span>Resend Verification</span>
          </button>
        )}
        <button type="button" onClick={onRetry} className="ciq-btn-primary flex-1">
          <RefreshCw className="w-4 h-4 shrink-0" />
          <span>Refresh Status</span>
        </button>
        <button type="button" onClick={onSignOut} className="ciq-btn-secondary">
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </AuthStatusShell>
  );
}

export function PendingApprovalScreen({
  email,
  message,
  onRetry,
  onSignOut,
}: {
  email: string;
  message?: string;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  return (
    <AuthStatusShell
      title="Administrator Approval Pending"
      subtitle={`Account: ${email || 'Signed-in user'}`}
    >
      <div
        className="p-3.5 rounded-[8px] border text-xs flex items-start gap-2.5"
        style={{
          backgroundColor: 'var(--status-warning-bg)',
          borderColor: 'var(--status-warning-border)',
          color: 'var(--status-warning-text)',
        }}
      >
        <Clock className="w-4 h-4 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          {message ||
            'Your account has been registered and requires administrator approval or an invitation before accessing CounselIQ workspaces.'}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onRetry} className="ciq-btn-primary flex-1">
          <RefreshCw className="w-4 h-4 shrink-0" />
          <span>Check Approval Status</span>
        </button>
        <button type="button" onClick={onSignOut} className="ciq-btn-secondary">
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </AuthStatusShell>
  );
}

export function AccessDeniedScreen({
  email,
  reason,
  onSignOut,
}: {
  email: string;
  reason?: string;
  onSignOut: () => void;
}) {
  return (
    <AuthStatusShell
      title="Access Denied"
      subtitle={`Signed in as ${email || 'unknown account'}`}
    >
      <div
        className="p-3.5 rounded-[8px] border text-xs flex items-start gap-2.5"
        style={{
          backgroundColor: 'var(--status-danger-bg)',
          borderColor: 'var(--status-danger-border)',
          color: 'var(--status-danger-text)',
        }}
      >
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
        <p className="leading-relaxed [overflow-wrap:anywhere]">
          {reason ||
            'This account does not currently hold permission to access the CounselIQ workspace. Contact your institution administrator.'}
        </p>
      </div>

      <button type="button" onClick={onSignOut} className="ciq-btn-primary w-full">
        <LogOut className="w-4 h-4 shrink-0" />
        <span>Sign Out &amp; Switch Account</span>
      </button>
    </AuthStatusShell>
  );
}

export function AuthErrorScreen({
  message,
  onRetry,
  onSignOut,
}: {
  message: string;
  onRetry: () => void;
  onSignOut?: () => void;
}) {
  return (
    <AuthStatusShell
      title="Workspace Initialization Issue"
      subtitle="We encountered a problem connecting to your CounselIQ account or workspace."
    >
      <div
        className="p-3.5 rounded-[8px] border text-xs flex items-start gap-2.5"
        style={{
          backgroundColor: 'var(--status-danger-bg)',
          borderColor: 'var(--status-danger-border)',
          color: 'var(--status-danger-text)',
        }}
      >
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        <p className="leading-relaxed [overflow-wrap:anywhere]">{message}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onRetry} className="ciq-btn-primary flex-1">
          <RefreshCw className="w-4 h-4 shrink-0" />
          <span>Retry Connection</span>
        </button>
        {onSignOut && (
          <button type="button" onClick={onSignOut} className="ciq-btn-secondary">
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out</span>
          </button>
        )}
      </div>
    </AuthStatusShell>
  );
}

export function PasswordActivationScreen({
  email,
  displayName,
  onActivated,
  onSignOut,
}: {
  email: string;
  displayName?: string;
  onActivated: (session: AuthSessionInfo) => void;
  onSignOut: () => void;
}) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentTempPassword, setCurrentTempPassword] = useState('');
  const [needsReauth, setNeedsReauth] = useState(false);
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (newPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.');
      return;
    }
    if (!/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setErrorMsg('Include both letters and at least one number in your new password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    const currentUser = auth?.currentUser;
    if (!currentUser) {
      setErrorMsg('Authentication session expired. Please sign in again.');
      return;
    }

    setSubmitting(true);
    try {
      if (needsReauth) {
        if (!currentTempPassword.trim()) {
          setErrorMsg('Please enter your temporary password to confirm your identity.');
          setSubmitting(false);
          return;
        }
        const credential = EmailAuthProvider.credential(email, currentTempPassword);
        await reauthenticateWithCredential(currentUser, credential);
      }

      try {
        await updatePassword(currentUser, newPassword);
      } catch (err) {
        const code = (err as { code?: string })?.code ?? '';
        if (code === 'auth/requires-recent-login') {
          setNeedsReauth(true);
          setErrorMsg('For security, confirm your temporary password below before setting a new password.');
          setSubmitting(false);
          return;
        }
        throw err;
      }

      await currentUser.getIdToken(true);
      const res = await completeAccountActivation();
      await currentUser.getIdToken(true);
      onActivated(res.session);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to activate your account. Please retry.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthStatusShell
      title="Activate Your CounselIQ Account"
      subtitle={`Welcome${displayName ? `, ${displayName}` : ''}. Set a personal password before accessing ${email}.`}
    >
      <div className="p-3.5 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-xs space-y-1.5">
        <div className="flex items-center gap-2 font-mono font-bold text-[var(--text-primary)]">
          <KeyRound className="w-4 h-4 shrink-0" />
          <span>First-Login Password Update Required</span>
        </div>
        <p className="text-[var(--text-secondary)] leading-relaxed">
          Your administrator provisioned this account with a temporary password. Replace it with your own password (8+ characters, letters &amp; numbers). Afterward, you can also sign in with Google using <strong>{email}</strong>.
        </p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-xs">
        {needsReauth && (
          <div>
            <label
              htmlFor="activate-temp-pw"
              className="block font-mono text-[11px] font-bold text-[var(--text-primary)] mb-1"
            >
              Temporary Password
            </label>
            <input
              id="activate-temp-pw"
              type={showPasswords ? 'text' : 'password'}
              required
              value={currentTempPassword}
              onChange={(e) => setCurrentTempPassword(e.target.value)}
              placeholder="Enter temporary password"
              className="ciq-input w-full"
            />
          </div>
        )}

        <div>
          <label
            htmlFor="activate-new-pw"
            className="block font-mono text-[11px] font-bold text-[var(--text-primary)] mb-1"
          >
            New Personal Password
          </label>
          <div className="relative">
            <input
              id="activate-new-pw"
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="ciq-input w-full pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="activate-confirm-pw"
            className="block font-mono text-[11px] font-bold text-[var(--text-primary)] mb-1"
          >
            Confirm New Password
          </label>
          <input
            id="activate-confirm-pw"
            type={showPasswords ? 'text' : 'password'}
            required
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
            className="ciq-input w-full"
          />
        </div>

        {errorMsg && (
          <div
            className="p-3 rounded-[8px] border text-xs flex items-start gap-2"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="[overflow-wrap:anywhere]">{errorMsg}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button type="submit" disabled={submitting} className="ciq-btn-primary flex-1">
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{submitting ? 'Activating Account...' : 'Save Password & Enter Workspace'}</span>
          </button>
          <button type="button" onClick={onSignOut} disabled={submitting} className="ciq-btn-secondary">
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out</span>
          </button>
        </div>
      </form>
    </AuthStatusShell>
  );
}
