import express, { type Request, type Response } from 'express';
import { DEMO_PERSONAS, issueSignedDemoToken, requireDemoAuth } from './demoAuth.js';
import {
  buildDemoFollowupPlan,
  buildDemoLiveAssist,
  createDemoCenterInSession,
  createDemoLeadInSession,
  createDemoTaskInSession,
  getScopedDemoWorkspace,
  updateDemoLeadInSession,
  updateDemoTaskInSession,
} from './demoData.js';
import {
  demoSessionRequestSchema,
  generalApiLimiter,
  searchQuerySchema,
  taskPrioritySchema,
  taskStatusSchema,
} from './security.js';
import { searchWorkspaceDataset } from '../src/utils/universalSearchBuilder.js';
import { z } from 'zod';

const demoCreateCenterSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    code: z.string().trim().min(2).max(16),
    location: z.string().trim().min(2).max(200),
    description: z.string().trim().max(500).optional(),
    contactEmail: z.string().trim().max(320).optional(),
  })
  .strict();

const demoCreateLeadSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    preferredCourse: z.string().trim().min(1).max(150),
    centerId: z.string().trim().min(1).max(80),
    phone: z.string().trim().min(4).max(40),
    leadStatus: z.enum(['Hot', 'Warm', 'Cold']).default('Warm'),
    assignedCounselorUid: z.string().trim().max(128).optional(),
    parentName: z.string().trim().max(120).optional(),
    email: z.string().trim().max(320).optional(),
    preferredLanguage: z.string().trim().max(80).optional(),
    nextFollowUp: z.string().trim().max(100).optional(),
    preCallBrief: z.string().trim().max(1500).optional(),
    applicationDeadline: z.string().trim().max(60).optional(),
    profileCategory: z.enum(['existing', 'lead']).optional(),
  })
  .strict();

const demoUpdateLeadSchema = demoCreateLeadSchema.partial().strict();

const demoCreateTaskSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(1000).default(''),
    studentId: z.string().trim().min(1).max(100),
    centerId: z.string().trim().max(80).optional(),
    assignedToUid: z.string().trim().min(1).max(128),
    priority: taskPrioritySchema.default('medium'),
    dueDate: z.string().trim().min(4).max(32),
    dueTime: z.string().trim().max(16).optional(),
  })
  .strict();

const demoUpdateTaskSchema = z
  .object({
    status: taskStatusSchema.optional(),
    assignedToUid: z.string().trim().max(128).optional(),
    priority: taskPrioritySchema.optional(),
  })
  .strict();

export function createDemoRouter(): express.Router {
  const router = express.Router();

  // List available demo persona metadata (non-sensitive static metadata)
  router.get('/personas', (_req: Request, res: Response) => {
    res.json({ personas: Object.values(DEMO_PERSONAS) });
  });

  // Issue an HMAC-signed, time-limited, role-restricted Visitor Demo session token
  router.post('/session', generalApiLimiter, (req: Request, res: Response) => {
    const parsed = demoSessionRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid demo persona selection.', requestId: req.requestId });
      return;
    }

    const issued = issueSignedDemoToken(parsed.data.persona);
    res.json({
      token: issued.token,
      expiresAt: issued.expiresAt,
      persona: issued.persona,
      isDemo: true,
    });
  });

  // Read-only role-scoped demo workspace payload (zero production Firestore access)
  router.get('/workspace', requireDemoAuth, (req: Request, res: Response) => {
    const payload = getScopedDemoWorkspace(req.demoSession!);
    res.json(payload);
  });

  // Demo Search strictly inside the isolated demo dataset
  router.get('/search', requireDemoAuth, (req: Request, res: Response) => {
    const parsed = searchQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid search query.', requestId: req.requestId });
      return;
    }
    const workspace = getScopedDemoWorkspace(req.demoSession!);
    const role = req.demoSession!.role;
    const result = searchWorkspaceDataset({
      query: parsed.data.q,
      category: parsed.data.category,
      limit: parsed.data.limit,
      offset: parsed.data.offset,
      actor: {
        role,
        institutionId: null,
        canAccessAdmin: role === 'super_admin' || role === 'admin',
        canViewUsers: role === 'super_admin' || role === 'admin',
        canViewInstitutions: false,
        canViewAuditLogs: false,
      },
      students: workspace.students,
      notes: Object.values(workspace.notesByStudent),
      calls: workspace.calls,
      notifications: workspace.notifications,
      knowledgeBase: workspace.knowledgeBase,
    });
    res.json(result);
  });

  // Ephemeral demo live-assist (never touches production DB or real student data)
  router.post('/live-assist', requireDemoAuth, (req: Request, res: Response) => {
    const lines = Array.isArray(req.body?.transcriptLines) ? req.body.transcriptLines : [];
    const safeLines = lines
      .slice(-16)
      .filter((l: unknown) => l && typeof l === 'object')
      .map((l: Record<string, unknown>) => ({
        speaker: String(l.speaker ?? 'Student').slice(0, 30),
        text: String(l.text ?? '').slice(0, 1000),
      }));
    const assist = buildDemoLiveAssist(req.demoSession!, safeLines);
    res.json(assist);
  });

  router.post('/followup-plan', requireDemoAuth, (req: Request, res: Response) => {
    const studentId = typeof req.body?.student?.id === 'string' ? req.body.student.id.trim() : '';
    if (!studentId) {
      res.status(400).json({ error: 'Student ID is required.', requestId: req.requestId });
      return;
    }
    try {
      const plan = buildDemoFollowupPlan(req.demoSession!, studentId);
      res.json(plan);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Forbidden';
      if (msg.startsWith('NO_CALL_HISTORY:')) {
        res.status(422).json({
          error: 'Not enough call history to generate a brief.',
          code: 'NO_CALL_HISTORY',
          requestId: req.requestId,
        });
        return;
      }
      res.status(403).json({ error: msg, requestId: req.requestId });
    }
  });

  // Ephemeral demo-only creation endpoints (role enforced, zero Firestore writes)
  router.post('/centers', requireDemoAuth, (req: Request, res: Response) => {
    const parsed = demoCreateCenterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid demo center payload.', requestId: req.requestId });
      return;
    }
    try {
      const center = createDemoCenterInSession(req.demoSession!, parsed.data);
      res.status(201).json({ center });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Forbidden';
      res.status(403).json({ error: msg, requestId: req.requestId });
    }
  });

  router.post('/leads', requireDemoAuth, (req: Request, res: Response) => {
    const parsed = demoCreateLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid demo lead payload.', requestId: req.requestId });
      return;
    }
    try {
      const lead = createDemoLeadInSession(req.demoSession!, parsed.data);
      res.status(201).json({ lead });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Forbidden';
      res.status(403).json({ error: msg, requestId: req.requestId });
    }
  });

  router.patch('/leads/:id', requireDemoAuth, (req: Request, res: Response) => {
    const parsed = demoUpdateLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid demo lead update payload.', requestId: req.requestId });
      return;
    }
    try {
      const lead = updateDemoLeadInSession(req.demoSession!, req.params.id, parsed.data);
      res.json({ lead });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Forbidden';
      res.status(403).json({ error: msg, requestId: req.requestId });
    }
  });

  router.post('/tasks', requireDemoAuth, (req: Request, res: Response) => {
    const parsed = demoCreateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid demo task payload.', requestId: req.requestId });
      return;
    }
    try {
      const task = createDemoTaskInSession(req.demoSession!, parsed.data);
      res.status(201).json({ task });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Forbidden';
      res.status(403).json({ error: msg, requestId: req.requestId });
    }
  });

  router.patch('/tasks/:id', requireDemoAuth, (req: Request, res: Response) => {
    const parsed = demoUpdateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid demo task update.', requestId: req.requestId });
      return;
    }
    try {
      const task = updateDemoTaskInSession(req.demoSession!, req.params.id, parsed.data);
      res.json({ task });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Forbidden';
      res.status(403).json({ error: msg, requestId: req.requestId });
    }
  });

  return router;
}
