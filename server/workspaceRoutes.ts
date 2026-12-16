import express, { type Request, type Response } from 'express';
import {
  requireActivatedAccount,
  requireAuth,
  requireSuperAdmin,
} from './auth.js';
import {
  adminEndpointLimiter,
  adminMutationLimiter,
  centerCreateSchema,
  centerUpdateSchema,
  leadCreateSchema,
  taskCreateSchema,
  taskPrioritySchema,
  taskStatusSchema,
  taskUpdateSchema,
} from './security.js';
import { AdminOperationError } from './adminStore.js';
import {
  archiveCenterIfUnused,
  createCenterRecord,
  createCenterLead,
  createTaskRecord,
  deleteTaskRecord,
  getAuthorizedLeadById,
  listAuthorizedCenters,
  listAuthorizedLeadsAndCalls,
  listAuthorizedTasks,
  listCenterDirectoryUsers,
  syncLegacyUserRecordsToSharedCollections,
  updateCenterRecord,
  updateTaskRecord,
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
  console.error(`[Workspace API Error] requestId=${req.requestId ?? 'n/a'}`, msg.slice(0, 280));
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

  return router;
}
