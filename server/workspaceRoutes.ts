import express, { type Request, type Response } from 'express';
import {
  isTransientFirestoreError,
  requireActivatedAccount,
  requireAuth,
  requireSuperAdmin,
} from './auth.js';
import {
  adminEndpointLimiter,
  adminMutationLimiter,
  bulkImportCommitSchema,
  bulkImportValidateSchema,
  callCommitmentsPatchSchema,
  callCreateSchema,
  centerCreateSchema,
  centerUpdateSchema,
  leadCreateSchema,
  leadUpdateSchema,
  recordingSessionUpsertSchema,
  taskCreateSchema,
  taskPrioritySchema,
  taskStatusSchema,
  taskUpdateSchema,
} from './security.js';
import { AdminOperationError } from './adminStore.js';
import type { RecordingSessionRecord } from '../src/types.js';
import {
  archiveCenterIfUnused,
  commitBulkLeadImport,
  createAuthorizedCallRecord,
  createCenterRecord,
  createCenterLead,
  createTaskRecord,
  deleteTaskRecord,
  deleteRecordingSessionForActor,
  getAuthorizedLeadById,
  listAuthorizedCallsForStudent,
  listAuthorizedCenters,
  listAuthorizedLeadsAndCalls,
  listAuthorizedTasks,
  listCenterDirectoryUsers,
  listRecordingSessionsForActor,
  syncLegacyUserRecordsToSharedCollections,
  updateAuthorizedCallCommitments,
  updateCenterLead,
  updateCenterRecord,
  updateTaskRecord,
  upsertRecordingSessionForActor,
  validateBulkLeadImport,
} from './workspaceStore.js';

function handleWorkspaceError(req: Request, res: Response, err: unknown): void {
  if (err instanceof AdminOperationError) {
    res.status(err.status).json({
      error: err.message,
      code: err.code,
      requestId: req.requestId,
    });
    return;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const errCode = (err as { code?: unknown })?.code ?? 'UNKNOWN';
  console.error(
    `[Workspace API Error] requestId=${req.requestId ?? 'n/a'} method=${req.method} path=${req.originalUrl} uid=${req.authUser?.uid ?? 'anon'} code=${String(errCode)}`,
    msg.slice(0, 320)
  );
  if (isTransientFirestoreError(err)) {
    res.status(503).json({
      error: 'Database service is temporarily busy or quota-limited. Please retry in a few moments.',
      code: 'DATABASE_UNAVAILABLE',
      requestId: req.requestId,
    });
    return;
  }
  res.status(500).json({
    error: `Workspace operation failed (ref: ${req.requestId ?? 'n/a'}).`,
    requestId: req.requestId,
  });
}

export function createWorkspaceRouter(): express.Router {
  const router = express.Router();

  router.use(requireAuth, requireActivatedAccount, adminEndpointLimiter);

  // ===========================================================================
  // Counseling Centers
  // ===========================================================================

  router.get('/centers', async (req: Request, res: Response) => {
    try {
      const centers = await listAuthorizedCenters(req.authUser!);
      res.json({ centers });
    } catch (err) {
      handleWorkspaceError(req, res, err);
    }
  });

  router.post(
    '/centers',
    requireSuperAdmin,
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      const parsed = centerCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid center creation payload.', requestId: req.requestId });
        return;
      }
      try {
        const center = await createCenterRecord({
          actor: req.authUser!,
          ...parsed.data,
          req,
        });
        res.status(201).json({ center });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  router.patch(
    '/centers/:id',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      const parsed = centerUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid center update payload.', requestId: req.requestId });
        return;
      }
      try {
        const center = await updateCenterRecord({
          actor: req.authUser!,
          centerId: req.params.id,
          patch: parsed.data,
          req,
        });
        res.json({ center });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  router.delete(
    '/centers/:id',
    requireSuperAdmin,
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      try {
        await archiveCenterIfUnused({
          actor: req.authUser!,
          centerId: req.params.id,
          req,
        });
        res.json({ deleted: true, id: req.params.id });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  // ===========================================================================
  // Center-Wise Leads & Staff Directory
  // ===========================================================================

  router.get('/staff/directory', async (req: Request, res: Response) => {
    try {
      const centerId = typeof req.query.centerId === 'string' ? req.query.centerId : undefined;
      const staff = await listCenterDirectoryUsers(req.authUser!, centerId);
      res.json({ staff });
    } catch (err) {
      handleWorkspaceError(req, res, err);
    }
  });

  router.get('/leads', async (req: Request, res: Response) => {
    try {
      await syncLegacyUserRecordsToSharedCollections(req.authUser!).catch(() => {});
      const centerId = typeof req.query.centerId === 'string' ? req.query.centerId : undefined;
      const data = await listAuthorizedLeadsAndCalls(req.authUser!, centerId);
      res.json(data);
    } catch (err) {
      handleWorkspaceError(req, res, err);
    }
  });

  router.get('/leads/:id', async (req: Request, res: Response) => {
    try {
      const lead = await getAuthorizedLeadById(req.authUser!, req.params.id);
      res.json({ lead });
    } catch (err) {
      handleWorkspaceError(req, res, err);
    }
  });

  router.post(
    '/leads',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      const parsed = leadCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid lead payload.', requestId: req.requestId });
        return;
      }
      try {
        const lead = await createCenterLead({
          actor: req.authUser!,
          input: parsed.data,
        });
        res.status(201).json({ lead });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  router.patch(
    '/leads/:id',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      const parsed = leadUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid lead update payload.', requestId: req.requestId });
        return;
      }
      try {
        const lead = await updateCenterLead({
          actor: req.authUser!,
          leadId: req.params.id,
          patch: parsed.data,
          req,
        });
        res.json({ lead });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  router.post(
    '/leads/import/validate',
    adminEndpointLimiter,
    async (req: Request, res: Response) => {
      const parsed = bulkImportValidateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid CSV import validation payload (max 500 rows per import).',
          requestId: req.requestId,
        });
        return;
      }
      try {
        const { validated } = await validateBulkLeadImport({
          actor: req.authUser!,
          rows: parsed.data.rows,
          defaultCenterId: parsed.data.defaultCenterId,
        });
        res.json(validated);
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  router.post(
    '/leads/import',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      const parsed = bulkImportCommitSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid CSV bulk import payload (max 500 rows per import).',
          requestId: req.requestId,
        });
        return;
      }
      try {
        const result = await commitBulkLeadImport({
          actor: req.authUser!,
          importJobId: parsed.data.importJobId,
          rows: parsed.data.rows,
          defaultCenterId: parsed.data.defaultCenterId,
          duplicatePolicy: parsed.data.duplicatePolicy,
          req,
        });
        res.status(result.summary.importedCount > 0 ? 201 : 200).json(result);
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  router.get('/leads/:id/calls', async (req: Request, res: Response) => {
    try {
      const result = await listAuthorizedCallsForStudent(req.authUser!, req.params.id);
      res.json(result);
    } catch (err) {
      handleWorkspaceError(req, res, err);
    }
  });

  router.post(
    '/calls',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      const parsed = callCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid call analysis payload.', requestId: req.requestId });
        return;
      }
      try {
        const saved = await createAuthorizedCallRecord({
          actor: req.authUser!,
          input: parsed.data,
        });
        res.status(201).json(saved);
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  router.patch(
    '/calls/:id/commitments',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      const parsed = callCommitmentsPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid commitments update payload.', requestId: req.requestId });
        return;
      }
      try {
        const call = await updateAuthorizedCallCommitments({
          actor: req.authUser!,
          callId: req.params.id,
          commitments: parsed.data.commitments,
        });
        res.json({ call });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  // ===========================================================================
  // Task Assignment & Management
  // ===========================================================================

  router.get('/tasks', async (req: Request, res: Response) => {
    try {
      const centerId = typeof req.query.centerId === 'string' ? req.query.centerId : undefined;
      const assignedToUid =
        typeof req.query.assignedToUid === 'string' ? req.query.assignedToUid : undefined;
      const dueDate = typeof req.query.dueDate === 'string' ? req.query.dueDate : undefined;

      const rawPriority = typeof req.query.priority === 'string' ? req.query.priority : undefined;
      const priority = rawPriority ? taskPrioritySchema.safeParse(rawPriority) : null;
      if (priority && !priority.success) {
        res.status(400).json({ error: 'Invalid task priority filter.', requestId: req.requestId });
        return;
      }

      const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
      const status = rawStatus ? taskStatusSchema.safeParse(rawStatus) : null;
      if (status && !status.success) {
        res.status(400).json({ error: 'Invalid task status filter.', requestId: req.requestId });
        return;
      }

      const tasks = await listAuthorizedTasks(req.authUser!, {
        centerId,
        assignedToUid,
        priority: priority?.success ? priority.data : undefined,
        status: status?.success ? status.data : undefined,
        dueDate,
      });
      res.json({ tasks });
    } catch (err) {
      handleWorkspaceError(req, res, err);
    }
  });

  router.post(
    '/tasks',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      const parsed = taskCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid task creation payload.', requestId: req.requestId });
        return;
      }
      try {
        const task = await createTaskRecord({
          actor: req.authUser!,
          input: parsed.data,
          req,
        });
        res.status(201).json({ task });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  router.patch(
    '/tasks/:id',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      const parsed = taskUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid task update payload.', requestId: req.requestId });
        return;
      }
      try {
        const task = await updateTaskRecord({
          actor: req.authUser!,
          taskId: req.params.id,
          patch: parsed.data,
          req,
        });
        res.json({ task });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  router.delete(
    '/tasks/:id',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      try {
        await deleteTaskRecord({
          actor: req.authUser!,
          taskId: req.params.id,
          req,
        });
        res.json({ deleted: true, id: req.params.id });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  // ===========================================================================
  // Recording Analyzer Checkpointed Sessions (Metadata + Transcript + Analysis)
  // ===========================================================================

  router.get('/recording-sessions', async (req: Request, res: Response) => {
    try {
      const sessions = await listRecordingSessionsForActor(req.authUser!);
      res.json({ sessions });
    } catch (err) {
      handleWorkspaceError(req, res, err);
    }
  });

  router.put(
    '/recording-sessions/:sessionId',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      const parsed = recordingSessionUpsertSchema.safeParse({
        ...(req.body ?? {}),
        sessionId: req.params.sessionId,
      });
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid recording session payload.', requestId: req.requestId });
        return;
      }
      try {
        const session = await upsertRecordingSessionForActor({
          actor: req.authUser!,
          session: {
            ...parsed.data,
            callerContext: parsed.data.callerContext ?? null,
            analysis: (parsed.data.analysis as RecordingSessionRecord['analysis']) ?? null,
            createdAt: parsed.data.createdAt ?? new Date().toISOString(),
            updatedAt: parsed.data.updatedAt ?? new Date().toISOString(),
          },
        });
        res.json({ session });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  router.delete(
    '/recording-sessions/:sessionId',
    adminMutationLimiter,
    async (req: Request, res: Response) => {
      try {
        await deleteRecordingSessionForActor(req.authUser!, req.params.sessionId);
        res.json({ deleted: true, sessionId: req.params.sessionId });
      } catch (err) {
        handleWorkspaceError(req, res, err);
      }
    }
  );

  return router;
}
