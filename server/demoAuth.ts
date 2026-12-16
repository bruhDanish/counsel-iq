import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { ROLE_DEFAULT_PERMISSIONS, type PlatformRole } from './permissions.js';
import type { DemoPersonaKey, DemoPersonaSummary } from '../src/types/demo.js';

const DEMO_SIGNING_SECRET =
  process.env.DEMO_TOKEN_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const DEMO_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

export const DEMO_PERSONAS: Record<DemoPersonaKey, DemoPersonaSummary> = {
  counselor: {
    key: 'counselor',
    label: 'Counselor',
    role: 'counselor',
    displayName: 'Meera Krishnan',
    initials: 'MK',
    designation: 'Admissions Counselor (Demo)',
    email: 'meera.demo@counseliq.example',
    centerIds: ['demo_ctr_bengaluru', 'demo_ctr_pune'],
    centerSummary: 'Bengaluru, Pune',
    summary:
      'Views assigned demo leads, runs Live Co-Pilot & Recording Analyzer, updates own assigned tasks, and sees personal notifications.',
    permissions: [...ROLE_DEFAULT_PERMISSIONS.counselor],
  },
  admin: {
    key: 'admin',
    label: 'Admin',
    role: 'admin',
    displayName: 'Arjun Sengupta',
    initials: 'AS',
    designation: 'Center Administrator (Demo)',
    email: 'arjun.demo@counseliq.example',
    centerIds: ['demo_ctr_bengaluru', 'demo_ctr_lucknow'],
    centerSummary: 'Bengaluru, Lucknow',
    summary:
      'Manages demo leads, counselors, tasks, and analytics scoped strictly to Bengaluru & Lucknow demo centers.',
    permissions: [...ROLE_DEFAULT_PERMISSIONS.admin],
  },
  lead: {
    key: 'lead',
    label: 'Team Lead',
    role: 'lead',
    displayName: 'Neha Kapoor',
    initials: 'NK',
    designation: 'Center Team Lead (Demo)',
    email: 'neha.demo@counseliq.example',
    centerIds: ['demo_ctr_noida', 'demo_ctr_pune'],
    centerSummary: 'Noida, Pune',
    summary:
      'Supervises demo counseling queues in Noida & Pune, assigns/reassigns tasks to counselors, and monitors SLA adherence without Admin user-creation rights.',
    permissions: [...ROLE_DEFAULT_PERMISSIONS.lead],
  },
  super_admin: {
    key: 'super_admin',
    label: 'Super Admin',
    role: 'super_admin',
    displayName: 'Vikramaditya Rao',
    initials: 'VR',
    designation: 'Platform Super Admin (Demo)',
    email: 'vikramaditya.demo@counseliq.example',
    centerIds: [
      'demo_ctr_bengaluru',
      'demo_ctr_lucknow',
      'demo_ctr_noida',
      'demo_ctr_pune',
    ],
    centerSummary: 'All Demo Centers',
    summary:
      'Full organization-wide visibility across all demo centers, center creation, demo role administration, and platform demo analytics.',
    permissions: [...ROLE_DEFAULT_PERMISSIONS.super_admin],
  },
};

export interface VerifiedDemoSession {
  sid: string;
  personaKey: DemoPersonaKey;
  persona: DemoPersonaSummary;
  role: PlatformRole;
  centerIds: string[];
  exp: number;
}

declare global {
  namespace Express {
    interface Request {
      demoSession?: VerifiedDemoSession;
    }
  }
}

export function issueSignedDemoToken(personaKey: DemoPersonaKey): {
  token: string;
  expiresAt: string;
  persona: DemoPersonaSummary;
  sid: string;
} {
  const sid = crypto.randomBytes(16).toString('hex');
  const exp = Date.now() + DEMO_TTL_MS;
  const payloadObj = { sid, persona: personaKey, exp };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', DEMO_SIGNING_SECRET)
    .update(payloadB64)
    .digest('base64url');

  return {
    token: `demo.${payloadB64}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
    persona: DEMO_PERSONAS[personaKey],
    sid,
  };
}

export function verifySignedDemoToken(rawToken: string): VerifiedDemoSession | null {
  if (!rawToken || !rawToken.startsWith('demo.')) return null;
  const parts = rawToken.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', DEMO_SIGNING_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sid?: unknown;
      persona?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.sid !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    const pKey = parsed.persona as DemoPersonaKey;
    if (!DEMO_PERSONAS[pKey]) return null;
    const persona = DEMO_PERSONAS[pKey];
    return {
      sid: parsed.sid,
      personaKey: pKey,
      persona,
      role: persona.role,
      centerIds: [...persona.centerIds],
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function requireDemoAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Active Visitor Demo session token required.',
      code: 'DEMO_AUTH_REQUIRED',
      requestId: req.requestId,
    });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const verified = verifySignedDemoToken(token);
  if (!verified) {
    res.status(401).json({
      error: 'Visitor demo session expired or invalid. Please restart Demo Mode.',
      code: 'DEMO_TOKEN_INVALID',
      requestId: req.requestId,
    });
    return;
  }

  req.demoSession = verified;
  next();
}
