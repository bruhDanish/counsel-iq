import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type { NextFunction, Request, Response } from 'express';
import { TtlCache } from './cache.js';
import {
  ALL_PERMISSIONS,
  DEFAULT_CENTER_IDS,
  ROLE_DEFAULT_PERMISSIONS,
  hasPermission,
  isAdminRole,
  normalizeRole,
  sanitizePermissions,
  type AdminPermission,
  type PlatformRole,
} from './permissions.js';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  role: PlatformRole;
  permissions: AdminPermission[];
  institutionId: string | null;
  centerIds: string[];
  primaryCenterId: string | null;
  mustChangePassword: boolean;
  authTime: number;
  isProtectedInitialSuperAdmin: boolean;
  legacySynced?: boolean;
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
let firestoreConfigured = false;

const USER_DOC_CACHE_TTL_MS = 30_000;
const MAX_USER_DOC_CACHE = 500;
const userDocCache = new TtlCache<TrustedUserRecord | null>(USER_DOC_CACHE_TTL_MS, MAX_USER_DOC_CACHE);

export function invalidateAuthUserCache(uid?: string): void {
  userDocCache.invalidate(uid);
}

export function isTransientFirestoreError(err: unknown): boolean {
  const code = String((err as { code?: unknown })?.code ?? '');
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    code === '8' ||
    code === '4' ||
    code === '14' ||
    code === 'RESOURCE_EXHAUSTED' ||
    code === 'DEADLINE_EXCEEDED' ||
    code === 'UNAVAILABLE' ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota exceeded') ||
    lower.includes('firestore_timeout') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('total timeout of api')
  );
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`FIRESTORE_TIMEOUT: ${label} exceeded ${timeoutMs}ms`);
      (err as { code?: string }).code = 'DEADLINE_EXCEEDED';
      reject(err);
    }, timeoutMs);

    promise.then(
      (val) => {
        if (timer) clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        if (timer) clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function getSafeFirestore(app: App = getFirebaseAdminApp()) {
  const db = getFirestore(app);
  if (!firestoreConfigured) {
    firestoreConfigured = true;
    try {
      db.settings({ ignoreUndefinedProperties: true });
    } catch {
      // Firestore settings may already be locked if initialized elsewhere
    }
  }
  return db;
}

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

export function hasAdminServiceAccountCredentials(): boolean {
  getFirebaseAdminApp();
  return hasAdminCredential;
}

export function getFirebaseAdminApp(): App {
  if (adminApp) return adminApp;
  const existing = getApps();
  if (existing.length > 0) {
    adminApp = existing[0];
    if (
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
    ) {
      hasAdminCredential = true;
    }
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
      if (typeof parsed?.private_key === 'string') {
        parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
      }
      adminApp = initializeApp({
        credential: cert(parsed),
        projectId: parsed.project_id || projectId,
      });
      hasAdminCredential = true;
      return adminApp;
    } catch (err) {
      console.error(
        '[Security] Invalid FIREBASE_SERVICE_ACCOUNT_JSON configuration:',
        err instanceof Error ? err.message : 'parse error'
      );
    }
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
    hasAdminCredential = true;
  }

  adminApp = initializeApp({ projectId });
  return adminApp;
}

interface TrustedUserRecord {
  role?: unknown;
  permissions?: unknown;
  institutionId?: unknown;
  centerIds?: unknown;
  primaryCenterId?: unknown;
  mustChangePassword?: unknown;
  status?: unknown;
  isProtectedInitialSuperAdmin?: unknown;
  displayName?: unknown;
  legacySyncedAt?: unknown;
}

function normalizeCenterIdArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.trim()) {
      out.add(entry.trim());
    }
  }
  return Array.from(out);
}

function resolveRole(decoded: DecodedIdToken, dbRecord: TrustedUserRecord | null): PlatformRole {
  const claimRoleRaw = typeof decoded.role === 'string' ? decoded.role.trim().toLowerCase() : '';
  const dbRoleRaw = typeof dbRecord?.role === 'string' ? dbRecord.role.trim().toLowerCase() : '';

  // Claims are primary signed identity; trusted server-side DB record must align if present
  if (claimRoleRaw === 'super_admin' && (!dbRoleRaw || dbRoleRaw === 'super_admin')) {
    return 'super_admin';
  }
  if (claimRoleRaw === 'admin') {
    if (dbRoleRaw === 'lead' || dbRoleRaw === 'counselor' || dbRoleRaw === 'viewer') {
      return dbRoleRaw;
    }
    return 'admin';
  }
  if (decoded.admin === true) {
    return 'admin';
  }

  if (dbRoleRaw) {
    return normalizeRole(dbRoleRaw);
  }
  if (claimRoleRaw) {
    return normalizeRole(claimRoleRaw);
  }

  const email = (decoded.email ?? '').toLowerCase();
  const adminEmails = parseListEnv(process.env.ADMIN_EMAILS);
  if (email && decoded.email_verified === true && adminEmails.includes(email)) {
    return 'admin';
  }

  return 'counselor';
}

function resolvePermissions(role: PlatformRole, dbRecord: TrustedUserRecord | null): AdminPermission[] {
  if (role === 'super_admin') {
    return [...ALL_PERMISSIONS];
  }
  if (role === 'viewer') {
    return [];
  }
  if (dbRecord && Array.isArray(dbRecord.permissions)) {
    const sanitized = sanitizePermissions(dbRecord.permissions, role);
    if (sanitized.length > 0 || role === 'admin') return sanitized;
  }
  return [...(ROLE_DEFAULT_PERMISSIONS[role] ?? [])];
}

function hasInstitutionAccess(
  decoded: DecodedIdToken,
  resolvedInstitutionId: string | null,
  role: PlatformRole
): { allowed: boolean; reason?: string } {
  if (role === 'super_admin') {
    return { allowed: true };
  }

  const allowedDomains = parseListEnv(process.env.ALLOWED_EMAIL_DOMAINS);
  const allowedEmails = parseListEnv(process.env.ALLOWED_EMAILS);
  const requireVerified = process.env.REQUIRE_EMAIL_VERIFIED === 'true';

  if (requireVerified && decoded.email_verified !== true) {
    return {
      allowed: false,
      reason: 'Email verification is required before accessing counseling APIs.',
    };
  }

  if (allowedDomains.length === 0 && allowedEmails.length === 0) {
    return { allowed: true };
  }

  if (resolvedInstitutionId) {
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
 * Enforces token revocation, disabled status, and trusted server-side roles/permissions.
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

  // Strictly block Visitor Demo tokens from ever reaching production authentication
  if (token.startsWith('demo.')) {
    res.status(403).json({
      error: 'Visitor demo sessions are isolated and cannot access production endpoints.',
      code: 'DEMO_ISOLATION_DENIED',
      requestId: req.requestId,
    });
    return;
  }

  try {
    const app = getFirebaseAdminApp();
    const decoded = await withTimeout(
      getAuth(app).verifyIdToken(token, hasAdminCredential),
      8000,
      'verifyIdToken'
    );

    if (decoded.disabled === true) {
      res.status(403).json({
        error: 'This account has been disabled by an administrator.',
        code: 'ACCOUNT_DISABLED',
        requestId: req.requestId,
      });
      return;
    }

    let dbRecord: TrustedUserRecord | null = null;
    if (hasAdminCredential) {
      try {
        dbRecord = await userDocCache.getOrLoad(decoded.uid, async () => {
          const snap = await withTimeout(
            getSafeFirestore(app).doc(`users/${decoded.uid}`).get(),
            5000,
            `requireAuth.userDoc(${decoded.uid})`
          );
          return snap.exists ? (snap.data() as TrustedUserRecord) : null;
        });
        if (dbRecord?.status === 'disabled') {
          res.status(403).json({
            error: 'This account has been disabled by an administrator.',
            code: 'ACCOUNT_DISABLED',
            requestId: req.requestId,
          });
          return;
        }
      } catch (dbErr) {
        console.warn(
          `[Auth] Could not read trusted user record for uid=${decoded.uid}:`,
          dbErr instanceof Error ? dbErr.message : 'error'
        );
      }
    }

    const role = resolveRole(decoded, dbRecord);
    const claimInstitution =
      typeof decoded.institutionId === 'string' && decoded.institutionId.trim()
        ? decoded.institutionId.trim()
        : null;
    const dbInstitution =
      typeof dbRecord?.institutionId === 'string' && dbRecord.institutionId.trim()
        ? dbRecord.institutionId.trim()
        : null;
    const institutionId = dbInstitution ?? claimInstitution;

    const access = hasInstitutionAccess(decoded, institutionId, role);
    if (!access.allowed) {
      res.status(403).json({
        error: access.reason ?? 'Insufficient permissions for this institution.',
        code: 'FORBIDDEN_INSTITUTION',
        requestId: req.requestId,
      });
      return;
    }

    const permissions = resolvePermissions(role, dbRecord);
    const dbCenters = normalizeCenterIdArray(dbRecord?.centerIds);
    const claimCenters = normalizeCenterIdArray(decoded.centerIds);
    const centerIds =
      role === 'super_admin'
        ? dbCenters.length > 0
          ? dbCenters
          : [...DEFAULT_CENTER_IDS]
        : dbCenters.length > 0
          ? dbCenters
          : claimCenters;
    const primaryCenterId =
      typeof dbRecord?.primaryCenterId === 'string' && dbRecord.primaryCenterId.trim()
        ? dbRecord.primaryCenterId.trim()
        : centerIds[0] ?? null;
    const mustChangePassword =
      dbRecord?.mustChangePassword === true || decoded.mustChangePassword === true;

    const displayName =
      (typeof dbRecord?.displayName === 'string' && dbRecord.displayName.trim()) ||
      (typeof decoded.name === 'string' && decoded.name.trim()) ||
      decoded.email?.split('@')[0] ||
      'User';

    req.authUser = {
      uid: decoded.uid,
      email: decoded.email ?? '',
      displayName,
      emailVerified: decoded.email_verified === true,
      role,
      permissions,
      institutionId,
      centerIds,
      primaryCenterId,
      mustChangePassword,
      authTime: typeof decoded.auth_time === 'number' ? decoded.auth_time : 0,
      isProtectedInitialSuperAdmin: dbRecord?.isProtectedInitialSuperAdmin === true,
      legacySynced: Boolean(dbRecord?.legacySyncedAt),
    };

    next();
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    const isRevoked = code === 'auth/id-token-revoked';
    const isDisabled = code === 'auth/user-disabled';
    if (isDisabled) {
      res.status(403).json({
        error: 'This account has been disabled by an administrator.',
        code: 'ACCOUNT_DISABLED',
        requestId: req.requestId,
      });
      return;
    }
    res.status(401).json({
      error: isRevoked
        ? 'Your session was revoked. Please sign in again.'
        : 'Session expired or invalid. Please sign in again.',
      code: isRevoked ? 'AUTH_REVOKED' : 'AUTH_INVALID',
      requestId: req.requestId,
    });
  }
}

export function requireActivatedAccount(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({
      error: 'Authentication required.',
      code: 'AUTH_REQUIRED',
      requestId: req.requestId,
    });
    return;
  }
  if (req.authUser.mustChangePassword) {
    res.status(403).json({
      error: 'You must change your temporary password before accessing CounselIQ modules.',
      code: 'PASSWORD_CHANGE_REQUIRED',
      requestId: req.requestId,
    });
    return;
  }
  next();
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
  if (req.authUser.mustChangePassword) {
    res.status(403).json({
      error: 'Complete your initial password change before accessing Admin controls.',
      code: 'PASSWORD_CHANGE_REQUIRED',
      requestId: req.requestId,
    });
    return;
  }
  if (!isAdminRole(req.authUser.role)) {
    res.status(403).json({
      error: 'Administrator privileges are required for this endpoint.',
      code: 'ADMIN_REQUIRED',
      requestId: req.requestId,
    });
    return;
  }
  next();
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({
      error: 'Authentication required.',
      code: 'AUTH_REQUIRED',
      requestId: req.requestId,
    });
    return;
  }
  if (req.authUser.role !== 'super_admin') {
    res.status(403).json({
      error: 'Super Admin privileges are required for this operation.',
      code: 'SUPER_ADMIN_REQUIRED',
      requestId: req.requestId,
    });
    return;
  }
  next();
}

export function requirePermission(permission: AdminPermission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({
        error: 'Authentication required.',
        code: 'AUTH_REQUIRED',
        requestId: req.requestId,
      });
      return;
    }
    if (!hasPermission(req.authUser.role, req.authUser.permissions, permission)) {
      res.status(403).json({
        error: `Missing required permission (${permission}).`,
        code: 'PERMISSION_DENIED',
        requestId: req.requestId,
      });
      return;
    }
    next();
  };
}

/**
 * Enforces recent Firebase authentication (`auth_time`) for sensitive admin actions
 * (promote, demote, delete account, security policy changes).
 */
export function requireRecentAuth(maxAgeSeconds = 1800) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({
        error: 'Authentication required.',
        code: 'AUTH_REQUIRED',
        requestId: req.requestId,
      });
      return;
    }
    if (process.env.ENFORCE_REAUTH_FOR_SENSITIVE_ADMIN === 'false') {
      next();
      return;
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!req.authUser.authTime || nowSeconds - req.authUser.authTime > maxAgeSeconds) {
      res.status(428).json({
        error: 'Recent authentication is required before performing this sensitive action. Please reauthenticate and retry.',
        code: 'REAUTH_REQUIRED',
        requestId: req.requestId,
      });
      return;
    }
    next();
  };
}
