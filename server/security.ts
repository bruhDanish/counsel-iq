import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';

// =============================================================================
// Request ID & CORS
// =============================================================================

export function attachRequestId(req: Request, res: Response, next: NextFunction): void {
  const reqId = crypto.randomUUID();
  req.requestId = reqId;
  res.setHeader('X-Request-Id', reqId);
  next();
}

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const rawList = process.env.ALLOWED_ORIGINS ?? '';
  for (const entry of rawList.split(',')) {
    const trimmed = entry.trim().replace(/\/+$/, '');
    if (trimmed) origins.add(trimmed);
  }

  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && /^https?:\/\//i.test(appUrl)) {
    try {
      origins.add(new URL(appUrl).origin);
    } catch {
      // Ignore invalid APP_URL
    }
  }

  const railwayDomain = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
  if (railwayDomain) {
    origins.add(`https://${railwayDomain}`);
  }

  if (process.env.NODE_ENV !== 'production') {
    const port = Number(process.env.PORT) || 3000;
    origins.add(`http://localhost:${port}`);
    origins.add(`http://127.0.0.1:${port}`);
  }

  return origins;
}

export function corsGuard(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }

  const allowed = getAllowedOrigins();
  const hostHeader = req.headers.host;
  const isSameHost =
    Boolean(hostHeader) &&
    (origin === `https://${hostHeader}` ||
      (process.env.NODE_ENV !== 'production' && origin === `http://${hostHeader}`));

  if (isSameHost || allowed.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
    return;
  }

  res.status(403).json({
    error: 'Origin is not permitted by CORS policy.',
    requestId: req.requestId,
  });
}

// =============================================================================
// Rate Limiters (Per-User when authenticated, normalized IPv4/IPv6 fallback)
// =============================================================================

function userOrIpKey(req: Request): string {
  if (req.authUser?.uid) {
    return `uid:${req.authUser.uid}`;
  }
  return `ip:${ipKeyGenerator(req.ip ?? '127.0.0.1')}`;
}

export const generalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `ip:${ipKeyGenerator(req.ip ?? '127.0.0.1')}`,
  message: { error: 'Too many requests from this IP. Please retry in a few minutes.' },
});

export const aiTextLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 45,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'AI analysis rate limit exceeded. Please wait briefly before retrying.' },
});

export const audioTranscribeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Audio transcription rate limit exceeded. Please wait briefly before retrying.' },
});

export const adminEndpointLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Administrator API rate limit exceeded. Please wait a moment before refreshing.' },
});

export const adminMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Administrator mutation rate limit exceeded. Please wait before submitting more changes.' },
});

export const searchEndpointLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 240,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Search rate limit exceeded. Please pause briefly before searching again.' },
});

export const searchCategorySchema = z.enum([
  'students',
  'notes',
  'calls',
  'tasks',
  'deadlines',
  'navigation',
  'resources',
]);

export const searchQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(120),
    category: searchCategorySchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(24),
    offset: z.coerce.number().int().min(0).max(500).default(0),
  })
  .strict();

// =============================================================================
// Input Validation Schemas (Strict — rejects unexpected fields)
// =============================================================================

export const approvedCampusSchema = z.string().trim().min(2).max(80);
export const approvedKbCampusSchema = z.string().trim().min(2).max(80);

const knowledgeItemSchema = z
  .object({
    id: z.string().trim().min(1).max(100),
    campus: approvedKbCampusSchema,
    centerId: z.string().trim().max(80).optional(),
    category: z.string().trim().min(1).max(60),
    title: z.string().trim().min(1).max(250),
    content: z.string().trim().min(1).max(10000),
    updatedAt: z.string().trim().max(60).optional(),
  })
  .passthrough();

const checklistItemSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(250),
  })
  .strict();

const studentContextSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    name: z.string().trim().max(120).optional(),
    parentName: z.string().trim().max(120).optional(),
    preferredCourse: z.string().trim().max(150).optional(),
    campus: approvedCampusSchema.optional(),
    assignedCounselor: z.string().trim().max(120).optional(),
    leadStatus: z.string().trim().max(30).optional(),
    preferredLanguage: z.string().trim().max(80).optional(),
  })
  .strip()
  .optional()
  .nullable();

export const liveAssistRequestSchema = z
  .object({
    transcriptLines: z
      .array(
        z
          .object({
            speaker: z.enum(['Counselor', 'Student', 'Parent']),
            text: z.string().trim().min(1).max(2000),
          })
          .strict()
      )
      .min(1)
      .max(120),
    knowledgeBase: z.array(knowledgeItemSchema).max(100).default([]),
    checklistItems: z.array(checklistItemSchema).max(50).default([]),
    studentContext: studentContextSchema,
  })
  .strict();

const callerContextSchema = z
  .object({
    callDirection: z.string().trim().max(80),
    contextSummary: z.string().trim().max(1000),
    speakers: z
      .array(
        z
          .object({
            speakerLabel: z.enum(['Counselor', 'Student', 'Parent']),
            detectedName: z.string().trim().max(120),
            confidence: z.enum(['High', 'Medium', 'Low']),
            evidence: z.string().trim().max(400),
          })
          .strict()
      )
      .max(10),
  })
  .strict()
  .optional()
  .nullable();

export const analyzeCallRequestSchema = z
  .object({
    transcript: z.string().trim().min(10).max(100000),
    studentContext: studentContextSchema,
    previousStudentContext: studentContextSchema,
    counselorName: z.string().trim().max(120).optional(),
    knowledgeBase: z.array(knowledgeItemSchema).max(100).default([]),
    callerContext: callerContextSchema,
  })
  .strict();

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/webm',
  'audio/ogg',
  'audio/aac',
  'audio/flac',
]);

export const transcribeRequestSchema = z
  .object({
    mimeType: z.string().trim().min(1).max(100),
    base64Audio: z.string().trim().min(16).max(25_000_000),
    studentContext: studentContextSchema,
    counselorName: z.string().trim().max(120).optional(),
    knowledgeBase: z.array(knowledgeItemSchema).max(100).default([]),
    speakerHint: z.string().trim().max(500).optional(),
    defaultSpeaker: z.enum(['Counselor', 'Student', 'Parent']).optional(),
    isLiveSegment: z.boolean().optional(),
  })
  .strict();

export const followupPlanRequestSchema = z
  .object({
    student: z
      .object({
        id: z.string().trim().min(1).max(100),
        name: z.string().trim().min(1).max(120),
        parentName: z.string().trim().max(120).default(''),
        preferredCourse: z.string().trim().max(150).default(''),
        campus: z.string().trim().max(60).default(''),
        leadStatus: z.string().trim().max(30).default('Warm'),
        preferredLanguage: z.string().trim().max(80).default('English'),
      })
      .strip(),
    calls: z
      .array(
        z
          .object({
            id: z.string().trim().max(100).optional(),
            studentId: z.string().trim().max(100).optional(),
            date: z.string().trim().max(60),
            summaryBullets: z.array(z.string().max(1000)).max(20).default([]),
            pendingQueries: z.array(z.string().max(1000)).max(30).default([]),
            commitments: z
              .array(
                z
                  .object({
                    promise: z.string().max(1000),
                    status: z.string().max(40),
                  })
                  .strip()
              )
              .max(50)
              .default([]),
          })
          .strip()
      )
      .max(50)
      .default([]),
  })
  .strict();

// =============================================================================
// Audio Binary Signature & MIME Validation
// =============================================================================

export function normalizeAudioMimeType(rawMime: string): string {
  const base = rawMime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  return base;
}

const MAX_AUDIO_BYTES = 18 * 1024 * 1024;
const MIN_AUDIO_BYTES = 64;

function matchesAudioSignature(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;

  // Reject obvious non-audio / dangerous file magic headers immediately
  const headAscii = buf.subarray(0, 16).toString('utf8').trimStart().toLowerCase();
  if (
    (buf[0] === 0x4d && buf[1] === 0x5a) || // PE/MZ executable
    (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) || // ELF
    (buf[0] === 0x23 && buf[1] === 0x21) || // Shebang script (#!)
    (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) || // ZIP/DOCX/JAR
    headAscii.startsWith('%pdf-') ||
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<script') ||
    headAscii.startsWith('<svg') ||
    headAscii.startsWith('<?xml')
  ) {
    return false;
  }

  switch (mime) {
    case 'audio/wav':
      return (
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WAVE'
      );
    case 'audio/ogg':
      return buf.subarray(0, 4).toString('ascii') === 'OggS';
    case 'audio/flac':
      return buf.subarray(0, 4).toString('ascii') === 'fLaC';
    case 'audio/webm':
      // EBML header: 1A 45 DF A3
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    case 'audio/mp4':
      // ISO Base Media File Format: "ftyp" at byte offset 4
      return buf.subarray(4, 8).toString('ascii') === 'ftyp';
    case 'audio/mpeg':
      // ID3 tag or MPEG audio frame sync (0xFF 0xE0)
      return (
        buf.subarray(0, 3).toString('ascii') === 'ID3' ||
        (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)
      );
    case 'audio/aac':
      // ADTS frame sync (0xFF 0xF0) or ADIF header
      return (
        buf.subarray(0, 4).toString('ascii') === 'ADIF' ||
        (buf[0] === 0xff && (buf[1] & 0xf0) === 0xf0)
      );
    default:
      return false;
  }
}

export function validateAudioPayload(
  rawMime: string,
  base64Audio: string
): { ok: true; mimeType: string; byteLength: number } | { ok: false; error: string } {
  const normalizedMime = normalizeAudioMimeType(rawMime);
  if (!ALLOWED_AUDIO_MIME_TYPES.has(normalizedMime)) {
    return {
      ok: false,
      error: `Unsupported audio format "${normalizedMime || 'unknown'}". Supported formats: MP3, WAV, M4A/MP4, WebM, OGG, AAC, FLAC.`,
    };
  }

  const stripped = base64Audio.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(stripped) || stripped.length % 4 !== 0) {
    return { ok: false, error: 'Malformed base64 audio payload.' };
  }

  const buffer = Buffer.from(stripped, 'base64');
  if (buffer.length < MIN_AUDIO_BYTES) {
    return { ok: false, error: 'Audio payload is too small or empty.' };
  }
  if (buffer.length > MAX_AUDIO_BYTES) {
    return { ok: false, error: 'Decoded audio file exceeds the 18 MB maximum limit.' };
  }

  if (!matchesAudioSignature(buffer, normalizedMime)) {
    return {
      ok: false,
      error: 'Uploaded file signature does not match a valid supported audio container.',
    };
  }

  return { ok: true, mimeType: normalizedMime, byteLength: buffer.length };
}

// =============================================================================
// LLM PII Minimization & Prompt Boundary Helpers
// =============================================================================

export function sanitizeStudentContextForLlm(
  ctx: z.infer<typeof studentContextSchema>
): Record<string, string> {
  if (!ctx) return {};
  const out: Record<string, string> = {};
  if (ctx.name) out.name = ctx.name;
  if (ctx.parentName) out.parentName = ctx.parentName;
  if (ctx.preferredCourse) out.preferredCourse = ctx.preferredCourse;
  if (ctx.campus) out.campus = ctx.campus;
  if (ctx.assignedCounselor) out.assignedCounselor = ctx.assignedCounselor;
  if (ctx.leadStatus) out.leadStatus = ctx.leadStatus;
  if (ctx.preferredLanguage) out.preferredLanguage = ctx.preferredLanguage;
  // Intentionally omits phone, email, and other contact PII
  return out;
}

export function wrapUntrustedText(label: string, text: string): string {
  const safeText = text
    .replace(/<\/untrusted_data>/gi, '&lt;/untrusted_data&gt;')
    .replace(/<untrusted_data/gi, '&lt;untrusted_data');
  return `<untrusted_data label="${label}">\n${safeText}\n</untrusted_data>`;
}

// =============================================================================
// LLM Output Validation Schemas
// =============================================================================

export const liveAssistOutputSchema = z.object({
  cueCards: z.array(
    z.object({
      title: z.string(),
      verifiedAnswer: z.string(),
      sourceRef: z.string(),
    })
  ),
  objectionAlert: z.object({
    detected: z.boolean(),
    category: z.string(),
    severity: z.string(),
    signal: z.string(),
    suggestedCounter: z.string(),
  }),
  coveredChecklistIds: z.array(z.string()),
  detectedLanguage: z.string(),
});

export const analyzeCallOutputSchema = z.object({
  summaryBullets: z.array(z.string()),
  studentInterests: z.array(z.string()),
  concernsAndObjections: z.array(
    z.object({
      topic: z.string(),
      detail: z.string(),
      severity: z.string(),
    })
  ),
  pendingQueries: z.array(z.string()),
  commitmentsMade: z.array(
    z.object({
      owner: z.string(),
      promise: z.string(),
      deadline: z.string(),
    })
  ),
  leadTemperature: z.string(),
  leadRationale: z.string(),
  studentSentiment: z.string(),
  parentSentiment: z.string(),
  detectedLanguage: z.string(),
  talkToListenRatio: z.number(),
  empathyScore: z.number(),
  followupRecommendations: z.object({
    bestTimeToCall: z.string(),
    openingTalkingPoints: z.array(z.string()),
    avoidMentioning: z.array(z.string()),
  }),
  whatsappDraft: z.string(),
  emailDraft: z.object({
    subject: z.string(),
    body: z.string(),
  }),
  atRiskFlag: z.boolean(),
  atRiskReason: z.string(),
});

export const followupPlanOutputSchema = z.object({
  thirtySecondBrief: z.string(),
  priorityTalkingPoints: z.array(z.string()),
  unresolvedBlockers: z.array(z.string()),
  doNotPitch: z.array(z.string()),
  recommendedWindow: z.string(),
});

// =============================================================================
// Super Admin & User Administration Validation Schemas (Strict)
// =============================================================================

export const platformRoleSchema = z.enum([
  'super_admin',
  'admin',
  'lead',
  'counselor',
  'viewer',
]);

export const adminPermissionSchema = z.enum([
  'users.view',
  'users.create',
  'users.edit',
  'users.disable',
  'users.delete',
  'admins.view',
  'admins.promote',
  'admins.demote',
  'institutions.view',
  'institutions.create',
  'institutions.edit',
  'institutions.delete',
  'centers.view',
  'centers.create',
  'centers.edit',
  'centers.delete',
  'leads.view_center',
  'leads.create',
  'leads.edit',
  'tasks.view_center',
  'tasks.assign',
  'tasks.manage',
  'analytics.view',
  'audit_logs.view',
  'settings.manage',
]);

export const adminCreateUserSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(320),
    temporaryPassword: z.string().min(8).max(128).optional(),
    institutionId: z.string().trim().max(128).nullable().optional(),
    centerIds: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
    primaryCenterId: z.string().trim().max(80).nullable().optional(),
    designation: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(40).optional(),
    teamLeadUid: z.string().trim().min(1).max(128).nullable().optional(),
    role: platformRoleSchema.default('counselor'),
    permissions: z.array(adminPermissionSchema).max(30).optional(),
    provisionMethod: z.enum(['invite', 'direct']).default('direct'),
  })
  .strict();

export const adminUpdateUserSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    institutionId: z.string().trim().max(128).nullable().optional(),
    centerIds: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
    primaryCenterId: z.string().trim().max(80).nullable().optional(),
    designation: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(40).optional(),
    teamLeadUid: z.string().trim().min(1).max(128).nullable().optional(),
    role: platformRoleSchema.optional(),
    status: z.enum(['active', 'disabled']).optional(),
    mustChangePassword: z.boolean().optional(),
  })
  .strict();

export const adminAssignTeamLeadSchema = z
  .object({
    teamLeadUid: z.string().trim().min(1).max(128).nullable(),
  })
  .strict();

export const centerCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    code: z
      .string()
      .trim()
      .min(2)
      .max(16)
      .regex(/^[a-zA-Z0-9_-]+$/),
    location: z.string().trim().min(2).max(200),
    description: z.string().trim().max(600).default(''),
    contactEmail: z.string().trim().email().max(320).optional().or(z.literal('')),
    contactPhone: z.string().trim().max(40).optional().or(z.literal('')),
    status: z.enum(['active', 'inactive']).default('active'),
    adminUids: z.array(z.string().trim().min(1).max(128)).max(50).optional(),
  })
  .strict();

export const centerUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    code: z
      .string()
      .trim()
      .min(2)
      .max(16)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
    location: z.string().trim().min(2).max(200).optional(),
    description: z.string().trim().max(600).optional(),
    contactEmail: z.string().trim().email().max(320).optional().or(z.literal('')),
    contactPhone: z.string().trim().max(40).optional().or(z.literal('')),
    status: z.enum(['active', 'inactive']).optional(),
    adminUids: z.array(z.string().trim().min(1).max(128)).max(50).optional(),
  })
  .strict();

export const taskPrioritySchema = z.enum(['low', 'medium', 'high', 'urgent']);
export const taskStatusSchema = z.enum(['pending', 'in_progress', 'completed', 'overdue']);

export const taskCreateSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(1000).default(''),
    studentId: z.string().trim().min(1).max(100),
    centerId: z.string().trim().min(1).max(80).optional(),
    assignedToUid: z.string().trim().min(1).max(128),
    priority: taskPrioritySchema.default('medium'),
    dueDate: z.string().trim().min(4).max(32),
    dueTime: z.string().trim().max(16).optional(),
  })
  .strict();

export const taskUpdateSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(1000).optional(),
    centerId: z.string().trim().min(1).max(80).optional(),
    assignedToUid: z.string().trim().min(1).max(128).optional(),
    priority: taskPrioritySchema.optional(),
    dueDate: z.string().trim().min(4).max(32).optional(),
    dueTime: z.string().trim().max(16).optional().or(z.literal('')),
    status: taskStatusSchema.optional(),
  })
  .strict();

export const leadCreateSchema = z
  .object({
    id: z.string().trim().min(2).max(100).optional(),
    profileCategory: z.enum(['existing', 'lead']).default('lead'),
    name: z.string().trim().min(1).max(120),
    parentName: z.string().trim().max(120).default('Not provided'),
    phone: z.string().trim().max(40).default(''),
    email: z.string().trim().max(320).default(''),
    preferredCourse: z.string().trim().min(1).max(150),
    centerId: z.string().trim().min(1).max(80),
    assignedCounselorUid: z.string().trim().max(128).optional(),
    assignedCounselor: z.string().trim().max(120).optional(),
    leadStatus: z.enum(['Hot', 'Warm', 'Cold']).default('Warm'),
    leadSource: z.string().trim().max(120).optional(),
    leadRationale: z.string().trim().max(600).default(''),
    preferredLanguage: z.string().trim().max(80).default('English'),
    preCallBrief: z.string().trim().max(1500).default(''),
    doNotPitch: z.array(z.string().trim().max(200)).max(20).default([]),
    nextFollowUp: z.string().trim().max(100).default('Tomorrow, 11:00 AM'),
    applicationDeadline: z.string().trim().max(60).optional().or(z.literal('')),
  })
  .strict();

export const leadUpdateSchema = z
  .object({
    profileCategory: z.enum(['existing', 'lead']).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    parentName: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(40).optional(),
    email: z.string().trim().max(320).optional(),
    preferredCourse: z.string().trim().min(1).max(150).optional(),
    centerId: z.string().trim().min(1).max(80).optional(),
    assignedCounselorUid: z.string().trim().max(128).optional(),
    assignedCounselor: z.string().trim().max(120).optional(),
    leadStatus: z.enum(['Hot', 'Warm', 'Cold']).optional(),
    leadSource: z.string().trim().max(120).optional(),
    leadRationale: z.string().trim().max(600).optional(),
    preferredLanguage: z.string().trim().max(80).optional(),
    preCallBrief: z.string().trim().max(1500).optional(),
    doNotPitch: z.array(z.string().trim().max(200)).max(20).optional(),
    nextFollowUp: z.string().trim().max(100).optional(),
    applicationDeadline: z.string().trim().max(60).optional().or(z.literal('')),
    atRiskFlag: z.boolean().optional(),
    atRiskReason: z.string().trim().max(400).optional(),
  })
  .strict();

export const demoSessionRequestSchema = z
  .object({
    persona: z.enum(['counselor', 'admin', 'lead', 'super_admin']).default('counselor'),
  })
  .strict();

export const adminDeleteUserSchema = z
  .object({
    confirmEmail: z.string().trim().email().max(320),
    reassignToUid: z.string().trim().min(1).max(128).nullable().optional(),
  })
  .strict();

export const adminPromoteSchema = z
  .object({
    role: z.enum(['admin', 'super_admin']).default('admin'),
    permissions: z.array(adminPermissionSchema).max(30).optional(),
    institutionId: z.string().trim().max(128).nullable().optional(),
    reason: z.string().trim().max(400).optional(),
  })
  .strict();

export const adminDemoteSchema = z
  .object({
    nextRole: z.enum(['lead', 'counselor', 'viewer']).default('counselor'),
    revokeTokens: z.boolean().default(true),
    reason: z.string().trim().max(400).optional(),
  })
  .strict();

export const adminUpdatePermissionsSchema = z
  .object({
    permissions: z.array(adminPermissionSchema).max(30),
  })
  .strict();

export const adminCreateInstitutionSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    code: z
      .string()
      .trim()
      .min(2)
      .max(32)
      .regex(/^[a-zA-Z0-9_-]+$/),
    campuses: z.array(approvedCampusSchema).min(1).max(25).default(['Pune']),
    contactEmail: z.string().trim().email().max(320).optional().or(z.literal('')),
    adminUids: z.array(z.string().trim().min(1).max(128)).max(25).optional(),
  })
  .strict();

export const adminUpdateInstitutionSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    code: z
      .string()
      .trim()
      .min(2)
      .max(32)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
    campuses: z.array(approvedCampusSchema).min(1).max(25).optional(),
    contactEmail: z.string().trim().email().max(320).optional().or(z.literal('')),
    status: z.enum(['active', 'inactive']).optional(),
    adminUids: z.array(z.string().trim().min(1).max(128)).max(25).optional(),
  })
  .strict();

export const adminCreateInvitationSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(320),
    institutionId: z.string().trim().max(128).nullable().optional(),
    centerIds: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
    designation: z.string().trim().max(120).optional(),
    teamLeadUid: z.string().trim().min(1).max(128).nullable().optional(),
    role: platformRoleSchema.default('counselor'),
    permissions: z.array(adminPermissionSchema).max(30).optional(),
    expiresInDays: z.number().int().min(1).max(30).default(7),
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z.string().trim().min(16).max(256),
  })
  .strict();

export const platformSecuritySettingsSchema = z
  .object({
    requireEmailVerifiedForPrivilege: z.boolean().optional(),
    allowPublicSignup: z.boolean().optional(),
    reauthWindowMinutes: z.number().int().min(5).max(120).optional(),
    allowedDomains: z.array(z.string().trim().min(2).max(120)).max(50).optional(),
  })
  .strict();

export const callCommitmentItemSchema = z
  .object({
    id: z.string().trim().min(1).max(100),
    owner: z.enum(['Counselor', 'Student', 'Parent']),
    promise: z.string().trim().min(1).max(1000),
    deadline: z.string().trim().max(100),
    status: z.enum(['Pending', 'Completed', 'Overdue']),
    createdAt: z.string().trim().max(60),
  })
  .strict();

export const callCreateSchema = z
  .object({
    id: z.string().trim().min(2).max(100).optional(),
    studentId: z.string().trim().min(1).max(100),
    date: z.string().trim().max(60).optional(),
    durationSec: z.number().int().min(0).max(86400),
    source: z.enum(['Live Co-Pilot', 'Uploaded Recording']),
    transcript: z.string().trim().min(1).max(100000),
    detectedLanguage: z.string().trim().min(1).max(100),
    summaryBullets: z.array(z.string().trim().max(1000)).max(20).default([]),
    studentInterests: z.array(z.string().trim().max(400)).max(30).default([]),
    concernsAndObjections: z
      .array(
        z
          .object({
            topic: z.string().trim().max(200),
            detail: z.string().trim().max(1000),
            severity: z.enum(['high', 'medium', 'low']),
          })
          .strict()
      )
      .max(30)
      .default([]),
    pendingQueries: z.array(z.string().trim().max(1000)).max(30).default([]),
    commitments: z.array(callCommitmentItemSchema).max(50).default([]),
    leadTemperature: z.enum(['Hot', 'Warm', 'Cold']),
    leadRationale: z.string().trim().max(1000).default(''),
    studentSentiment: z.enum(['Positive', 'Neutral', 'Hesitant', 'Concerned']),
    parentSentiment: z.enum(['Positive', 'Neutral', 'Hesitant', 'Concerned', 'Not Present']),
    talkToListenRatio: z.number().int().min(0).max(100),
    empathyScore: z.number().int().min(0).max(100),
    checklistCoveredCount: z.number().int().min(0).max(50),
    checklistTotalCount: z.number().int().min(1).max(50),
    followupRecommendations: z
      .object({
        bestTimeToCall: z.string().trim().max(300).default(''),
        openingTalkingPoints: z.array(z.string().trim().max(500)).max(20).default([]),
        avoidMentioning: z.array(z.string().trim().max(300)).max(25).default([]),
      })
      .strict(),
    whatsappDraft: z.string().trim().max(4000).default(''),
    emailDraft: z
      .object({
        subject: z.string().trim().max(300).default(''),
        body: z.string().trim().max(10000).default(''),
      })
      .strict(),
    atRiskFlag: z.boolean().default(false),
    atRiskReason: z.string().trim().max(1000).default(''),
  })
  .strict();

export const callCommitmentsPatchSchema = z
  .object({
    commitments: z.array(callCommitmentItemSchema).max(50),
  })
  .strict();

export const recordingSessionStatusSchema = z.enum([
  'created',
  'uploading',
  'uploaded',
  'transcribing',
  'transcribed',
  'analyzing',
  'completed',
  'failed',
]);

export const bulkImportRowSchema = z
  .object({
    rowNumber: z.number().int().min(1).max(2000),
    clientRowKey: z.string().trim().min(1).max(120),
    studentId: z.string().trim().max(100).optional(),
    name: z.string().trim().max(120).default(''),
    parentName: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(40).default(''),
    email: z.string().trim().max(320).optional(),
    preferredCourse: z.string().trim().max(150).default(''),
    centerQuery: z.string().trim().max(120).default(''),
    assignedCounselorQuery: z.string().trim().max(160).optional(),
    assignedTeamLeadQuery: z.string().trim().max(160).optional(),
    preferredLanguage: z.string().trim().max(80).optional(),
    leadSource: z.string().trim().max(120).optional(),
    leadStatus: z.string().trim().max(40).optional(),
    remarks: z.string().trim().max(1500).optional(),
    profileCategory: z.enum(['existing', 'lead']).optional(),
    allowDuplicate: z.boolean().optional(),
  })
  .strict();

export const bulkImportValidateSchema = z
  .object({
    defaultCenterId: z.string().trim().max(80).optional(),
    rows: z.array(bulkImportRowSchema).min(1).max(500),
  })
  .strict();

export const bulkImportCommitSchema = z
  .object({
    importJobId: z.string().trim().min(4).max(100),
    defaultCenterId: z.string().trim().max(80).optional(),
    duplicatePolicy: z.enum(['skip', 'allow_selected']).default('skip'),
    rows: z.array(bulkImportRowSchema).min(1).max(500),
  })
  .strict();

export const recordingSessionUpsertSchema = z
  .object({
    sessionId: z.string().trim().min(4).max(100),
    studentId: z.string().trim().max(100).default(''),
    studentName: z.string().trim().max(120).optional(),
    status: recordingSessionStatusSchema,
    uploadedFileMeta: z
      .object({
        name: z.string().trim().min(1).max(260),
        mimeType: z.string().trim().max(120),
        sizeBytes: z.number().int().min(0).max(25_000_000),
        uploadedAt: z.string().trim().max(60),
        hasLocalAudio: z.boolean().optional(),
      })
      .strict()
      .nullable()
      .default(null),
    speakerHint: z.string().trim().max(500).default(''),
    transcript: z.string().max(100000).default(''),
    callerContext: callerContextSchema,
    analysis: analyzeCallOutputSchema.nullable().default(null),
    saved: z.boolean().default(false),
    savedCallId: z.string().trim().max(100).optional(),
    errorMsg: z.string().max(500).nullable().default(null),
    statusMessage: z.string().max(500).nullable().default(null),
    isTranscriptionPaused: z.boolean().default(false),
    isAnalysisPaused: z.boolean().default(false),
    createdAt: z.string().trim().max(60).optional(),
    updatedAt: z.string().trim().max(60).optional(),
  })
  .strict();
