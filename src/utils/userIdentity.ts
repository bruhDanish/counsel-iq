import type { User } from 'firebase/auth';
import type { AuthSessionInfo } from '../types/admin';

/**
 * Generates clean 1-2 character uppercase initials from a user's display name or email.
 * Examples:
 * - "Danish Khan" -> "DK"
 * - "Ananya Sharma" -> "AS"
 * - "Rahul" -> "R"
 */
export function computeUserInitials(nameOrEmail?: string | null): string {
  const raw = (nameOrEmail ?? '').trim();
  if (!raw) return 'CI';

  const base = raw.includes('@') ? raw.split('@')[0] : raw;
  const cleaned = base
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'CI';

  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length === 1) {
    const ch = parts[0].replace(/[^a-zA-Z0-9]/g, '').charAt(0);
    return (ch || parts[0].charAt(0)).toUpperCase();
  }

  const first = parts[0].replace(/[^a-zA-Z0-9]/g, '').charAt(0);
  const last = parts[parts.length - 1].replace(/[^a-zA-Z0-9]/g, '').charAt(0);
  const pair = `${first}${last}`.trim();
  return pair ? pair.toUpperCase() : parts[0].charAt(0).toUpperCase();
}

export interface ResolvedProfileIdentity {
  displayName: string;
  email: string;
  initials: string;
  subtitle: string;
  isLoading: boolean;
}

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  admin: 'Administrator',
  lead: 'Team Lead',
  counselor: 'Admissions Counselor',
  viewer: 'Viewer',
};

export function resolveAuthenticatedIdentity(params: {
  firebaseUser: User | null;
  sessionInfo: AuthSessionInfo | null;
  sessionResolved: boolean;
  authLoading: boolean;
}): ResolvedProfileIdentity {
  const { firebaseUser, sessionInfo, sessionResolved, authLoading } = params;

  if (authLoading || (firebaseUser && !sessionResolved && !firebaseUser.displayName && !firebaseUser.email)) {
    return {
      displayName: 'Loading account...',
      email: '',
      initials: '··',
      subtitle: 'Verifying profile',
      isLoading: true,
    };
  }

  const email = (firebaseUser?.email || sessionInfo?.email || '').trim();
  const displayName = (
    firebaseUser?.displayName?.trim() ||
    sessionInfo?.displayName?.trim() ||
    (email ? email.split('@')[0] : '') ||
    'Counselor'
  ).trim();

  const initials = computeUserInitials(displayName || email);
  const roleLabel = sessionInfo?.role ? ROLE_LABELS[sessionInfo.role] ?? 'Admissions Counselor' : 'Counselor';
  const subtitle = !sessionResolved && firebaseUser ? 'Syncing profile...' : roleLabel;

  return {
    displayName,
    email,
    initials,
    subtitle,
    isLoading: Boolean(firebaseUser && !sessionResolved && !displayName),
  };
}
