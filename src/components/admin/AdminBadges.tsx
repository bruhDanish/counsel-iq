import { Lock, Shield, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import type { InvitationRecord, PlatformRole } from '../../types/admin';

export function RoleBadge({
  role,
  isProtected,
}: {
  role: PlatformRole;
  isProtected?: boolean;
}) {
  if (role === 'super_admin') {
    return (
      <span
        className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border whitespace-nowrap"
        style={{
          backgroundColor: 'var(--btn-primary-bg)',
          color: 'var(--btn-primary-text)',
          borderColor: 'var(--btn-primary-bg)',
        }}
      >
        <ShieldCheck className="w-3 h-3 shrink-0" />
        Super Admin
        {isProtected && <Lock className="w-2.5 h-2.5 shrink-0 ml-0.5" aria-label="Protected initial Super Admin" />}
      </span>
    );
  }

  if (role === 'admin') {
    return (
      <span
        className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border whitespace-nowrap"
        style={{
          backgroundColor: 'var(--status-warning-bg)',
          color: 'var(--status-warning-text)',
          borderColor: 'var(--status-warning-border)',
        }}
      >
        <Shield className="w-3 h-3 shrink-0" />
        Admin
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] whitespace-nowrap">
      {role === 'lead' ? 'Team Lead' : role === 'viewer' ? 'Viewer' : 'Counselor'}
    </span>
  );
}

export function StatusBadge({
  status,
}: {
  status: 'active' | 'disabled' | 'deleted' | 'inactive' | InvitationRecord['status'];
}) {
  if (status === 'active' || status === 'accepted') {
    return (
      <span
        className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded border whitespace-nowrap"
        style={{
          backgroundColor: 'var(--status-success-bg)',
          color: 'var(--status-success-text)',
          borderColor: 'var(--status-success-border)',
        }}
      >
        <UserCheck className="w-3 h-3 shrink-0" />
        {status}
      </span>
    );
  }

  if (status === 'pending') {
    return (
      <span
        className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded border whitespace-nowrap"
        style={{
          backgroundColor: 'var(--status-warning-bg)',
          color: 'var(--status-warning-text)',
          borderColor: 'var(--status-warning-border)',
        }}
      >
        Pending
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded border whitespace-nowrap"
      style={{
        backgroundColor: 'var(--status-danger-bg)',
        color: 'var(--status-danger-text)',
        borderColor: 'var(--status-danger-border)',
      }}
    >
      <UserX className="w-3 h-3 shrink-0" />
      {status}
    </span>
  );
}

export function formatAdminDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
