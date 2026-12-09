import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import type { NextFunction, Request, Response } from 'express';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: 'admin' | 'counselor';
  institutionId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
      requestId?: string;
    }
  }
}

let adminApp: App | null = null;
let hasAdminCredential = false;

function parseListEnv(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function isFirebaseAuthEnforcementEnabled(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim() ||
      process.env.NODE_ENV === 'production'
  );
}

function getFirebaseAdminApp(): App {
  if (adminApp) return adminApp;
  const existing = getApps();
  if (existing.length > 0) {
    adminApp = existing[0];
    return adminApp;
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    'counseliq-20261208';

  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (serviceAccountJson) {
    try {
      const parsed = JSON.parse(serviceAccountJson);
      adminApp = initializeApp({
        credential: cert(parsed),
        projectId: parsed.project_id || projectId,
      });
      hasAdminCredential = true;
      return adminApp;
    } catch (err) {
      console.error('[Security] Invalid FIREBASE_SERVICE_ACCOUNT_JSON configuration:', err instanceof Error ? err.message : 'parse error');
    }
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
    hasAdminCredential = true;
  }

  adminApp = initializeApp({ projectId });
  return adminApp;
}

function resolveRole(decoded: DecodedIdToken): 'admin' | 'counselor' {
  const claimRole = typeof decoded.role === 'string' ? decoded.role.toLowerCase() : '';
  if (claimRole === 'admin' || decoded.admin === true) {
    return 'admin';
  }
  const email = (decoded.email ?? '').toLowerCase();
  const adminEmails = parseListEnv(process.env.ADMIN_EMAILS);
  if (email && decoded.email_verified === true && adminEmails.includes(email)) {
    return 'admin';
  }
  return 'counselor';
}

function hasInstitutionAccess(decoded: DecodedIdToken): { allowed: boolean; reason?: string } {
  const allowedDomains = parseListEnv(process.env.ALLOWED_EMAIL_DOMAINS);
  const allowedEmails = parseListEnv(process.env.ALLOWED_EMAILS);
  const requireVerified = process.env.REQUIRE_EMAIL_VERIFIED === 'true';

  if (requireVerified && decoded.email_verified !== true) {
    return { allowed: false, reason: 'Email verification is required before accessing counseling APIs.' };
  }

  // If no allowlist is configured, any authenticated Firebase user in the project is allowed
  if (allowedDomains.length === 0 && allowedEmails.length === 0) {
    return { allowed: true };
  }

  // Verified server-set custom claim grants institution access
  if (typeof decoded.institutionId === 'string' && decoded.institutionId.trim().length > 0) {
    return { allowed: true };
  }

  const email = (decoded.email ?? '').toLowerCase();
  const domain = email.includes('@') ? email.split('@')[1] : '';

  if (email && allowedEmails.includes(email)) {
    return { allowed: true };
  }
  if (domain && allowedDomains.includes(domain)) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Your account is not authorized for this institution workspace.',
  };
}

/**
 * Verifies the Firebase ID token from `Authorization: Bearer <token>`.
 * Checks revocation when service account credentials are configured.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Authentication required. Please sign in to continue.',
      code: 'AUTH_REQUIRED',
      requestId: req.requestId,
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 8192) {
    res.status(401).json({
      error: 'Invalid authorization token.',
      code: 'AUTH_INVALID',
      requestId: req.requestId,
    });
    return;
  }

  try {
    const app = getFirebaseAdminApp();
    const decoded = await getAuth(app).verifyIdToken(token, hasAdminCredential);
    const access = hasInstitutionAccess(decoded);
    if (!access.allowed) {
      res.status(403).json({
        error: access.reason ?? 'Insufficient permissions for this institution.',
        code: 'FORBIDDEN_INSTITUTION',
        requestId: req.requestId,
      });
      return;
    }

    req.authUser = {
      uid: decoded.uid,
      email: decoded.email ?? '',
      emailVerified: decoded.email_verified === true,
      role: resolveRole(decoded),
      institutionId:
        typeof decoded.institutionId === 'string' && decoded.institutionId.trim()
          ? decoded.institutionId.trim()
          : null,
    };

    next();
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    const isRevoked = code === 'auth/id-token-revoked';
    res.status(401).json({
      error: isRevoked
        ? 'Your session was revoked. Please sign in again.'
        : 'Session expired or invalid. Please sign in again.',
      code: isRevoked ? 'AUTH_REVOKED' : 'AUTH_INVALID',
      requestId: req.requestId,
    });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({
      error: 'Authentication required.',
      code: 'AUTH_REQUIRED',
      requestId: req.requestId,
    });
    return;
  }
  if (req.authUser.role !== 'admin') {
    res.status(403).json({
      error: 'Administrator privileges are required for this endpoint.',
      code: 'ADMIN_REQUIRED',
      requestId: req.requestId,
    });
    return;
  }
  next();
}
