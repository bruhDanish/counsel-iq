import { useState } from 'react';
import { CheckCircle2, Loader2, Mail, X } from 'lucide-react';
import { auth } from '../lib/firebase';
import { acceptInvitation } from '../services/adminApi';

interface InviteAcceptModalProps {
  token: string;
  userEmail: string;
  onDismiss: () => void;
  onAccepted: (msg: string) => void;
}

export default function InviteAcceptModal({
  token,
  userEmail,
  onDismiss,
  onAccepted,
}: InviteAcceptModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAccept = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await acceptInvitation(token);
      if (auth?.currentUser) {
        await auth.currentUser.getIdToken(true);
      }
      onAccepted(
        `Invitation accepted! Assigned role: ${res.role}${res.institutionId ? ` (${res.institutionId})` : ''}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="ciq-card-elevated max-w-md w-full p-5 space-y-4 text-xs">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-[var(--text-primary)]" />
            <h3 className="font-mono text-sm font-bold text-[var(--text-primary)]">
              Accept Workspace Invitation
            </h3>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss invitation"
            className="ciq-btn-ghost !min-h-[30px] !px-2"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[var(--text-secondary)]">
          You opened a CounselIQ invitation link while signed in as{' '}
          <strong className="text-[var(--text-primary)]">{userEmail}</strong>. Accepting binds the
          server-assigned role and institution to your account.
        </p>

        {error && (
          <div
            className="p-3 rounded-[8px] border"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onDismiss} className="ciq-btn-secondary">
            Ignore
          </button>
          <button type="button" disabled={busy} onClick={handleAccept} className="ciq-btn-primary">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>Accept Invitation</span>
          </button>
        </div>
      </div>
    </div>
  );
}
