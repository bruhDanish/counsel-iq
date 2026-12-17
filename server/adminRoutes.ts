import express, { type Request, type Response } from 'express';
import {
  getPlatformSecuritySettings,
  acceptInvitationToken,
  AdminOperationError,
  assignCounselorToTeamLead,
  bootstrapUserSessionOnLogin,
  completeFirstLoginActivation,
  createInstitution,
  createInvitationOrUser,
  deleteUserPreservingRecords,
  demoteAdminUser,
  getAdminDashboardOverview,
  getManagedUserDetail,
  listAllManagedUsers,
  listAuditLogs,
  listInstitutions,
  listInvitations,
  promoteUserToAdmin,
  resendInvitation,
  revokeInvitation,
  setUserDisabledState,
  updateAdminPermissions,
  updateInstitution,
  updateManagedUser,
  updatePlatformSecuritySettings,
  writeAuditLog,
} from './adminStore.js';
import {
  hasAdminServiceAccountCredentials,
  isTransientFirestoreError,
  requireAdmin,
  requireAuth,
  requirePermission,
  requireRecentAuth,
  requireSuperAdmin,
} from './auth.js';
import { ALL_PERMISSIONS, ROLE_DEFAULT_PERMISSIONS } from './permissions.js';
import {
  acceptInvitationSchema,
  adminAssignTeamLeadSchema,
  adminCreateInstitutionSchema,
  adminCreateInvitationSchema,
  adminCreateUserSchema,
  adminDeleteUserSchema,
  adminDemoteSchema,
  adminEndpointLimiter,
  adminMutationLimiter,
  adminPromoteSchema,
  adminUpdateInstitutionSchema,
  adminUpdatePermissionsSchema,
  adminUpdateUserSchema,
  platformSecuritySettingsSchema,
} from './security.js';

function handleAdminError(
  req: Request,
  res: Response,
  err: unknown,
  auditContext?: { action: string; targetType: string; targetId?: string }
): void {
  if (err instanceof AdminOperationError) {
    if (auditContext && req.authUser && (err.status === 403 || err.status === 409)) {
      void writeAuditLog({
        actorUid: req.authUser.uid,
        actorEmail: req.authUser.email,
        actorRole: req.authUser.role,
        action: `${auditContext.action}_DENIED`,
        targetType: auditContext.targetType,
        targetId: auditContext.targetId ?? 'unknown',
        status: 'failure',
        requestId: req.requestId,
        after: { code: err.code, reason: err.message },
      });
    }
    res.status(err.status).json({
      error: err.message,
      code: err.code,
      requestId: req.requestId,
    });
    return;
  }

  const rawMsg = err instanceof Error ? err.message : String(err);
  const errCode = (err as { code?: unknown })?.code ?? 'UNKNOWN';
  console.error(
    `[Admin API Error] requestId=${req.requestId ?? 'n/a'} method=${req.method} path=${req.originalUrl} uid=${req.authUser?.uid ?? 'anon'} code=${String(errCode)}`,
    rawMsg.slice(0, 360)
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
    error: `Unexpected server error during administrative operation (ref: ${req.requestId ?? 'n/a'}).`,
    requestId: req.requestId,
  });
}

export function createSessionAndInviteRouter() {
  const router = express.Router();

  router.get('/auth/session', requireAuth, async (req: Request, res: Response) => {
    try {
      const session = await bootstrapUserSessionOnLogin(req.authUser!, req);
      res.json(session);
    } catch (err) {
      handleAdminError(req, res, err, { action: 'AUTH_SESSION_INIT', targetType: 'user', targetId: req.authUser?.uid });
    }
  });

  router.post(
    '/auth/complete-activation',
    requireAuth,
    adminEndpointLimiter,
    async (req: Request, res: Response) => {
      try {
        const session = await completeFirstLoginActivation({
          actor: req.authUser!,
          req,
        });
        res.json(session);
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'ACCOUNT_ACTIVATE',
          targetType: 'user',
          targetId: req.authUser?.uid,
        });
      }
    }
  );

  router.post(
    '/invitations/accept',
    requireAuth,
    adminEndpointLimiter,
    async (req: Request, res: Response) => {
      const parsed = acceptInvitationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid invitation token format.', requestId: req.requestId });
        return;
      }

      try {
        const result = await acceptInvitationToken({
          actor: req.authUser!,
          rawToken: parsed.data.token,
          req,
        });
        res.json(result);
      } catch (err) {
        handleAdminError(req, res, err, { action: 'INVITATION_ACCEPT', targetType: 'invitation' });
      }
    }
  );

  return router;
}

export function createAdminRouter() {
  const router = express.Router();

  router.use(requireAuth, requireAdmin, adminEndpointLimiter);
  router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    adminMutationLimiter(req, res, next);
  });

  router.get('/dashboard', requirePermission('analytics.view'), async (req: Request, res: Response) => {
    try {
      const overview = await getAdminDashboardOverview(req.authUser!);
      res.json({
        ...overview,
        adminCredentialsConfigured: hasAdminServiceAccountCredentials(),
      });
    } catch (err) {
      handleAdminError(req, res, err);
    }
  });

  router.get('/permissions', (_req: Request, res: Response) => {
    res.json({
      allPermissions: ALL_PERMISSIONS,
      roleDefaults: ROLE_DEFAULT_PERMISSIONS,
    });
  });

  router.get('/users', requirePermission('users.view'), async (req: Request, res: Response) => {
    try {
      const users = await listAllManagedUsers(req.authUser!);
      res.json({ users });
    } catch (err) {
      handleAdminError(req, res, err);
    }
  });

  router.get('/users/:uid', requirePermission('users.view'), async (req: Request, res: Response) => {
    try {
      const user = await getManagedUserDetail(req.authUser!, req.params.uid);
      res.json({ user });
    } catch (err) {
      handleAdminError(req, res, err);
    }
  });

  router.post('/users', requirePermission('users.create'), async (req: Request, res: Response) => {
    const parsed = adminCreateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user provisioning payload.', requestId: req.requestId });
      return;
    }

    try {
      const result = await createInvitationOrUser({
        actor: req.authUser!,
        name: parsed.data.name,
        email: parsed.data.email,
        temporaryPassword: parsed.data.temporaryPassword,
        institutionId: parsed.data.institutionId ?? null,
        centerIds: parsed.data.centerIds,
        primaryCenterId: parsed.data.primaryCenterId,
        designation: parsed.data.designation,
        phone: parsed.data.phone,
        teamLeadUid: parsed.data.teamLeadUid,
        role: parsed.data.role,
        permissions: parsed.data.permissions,
        provisionMethod: parsed.data.provisionMethod,
        req,
      });
      res.status(201).json(result);
    } catch (err) {
      handleAdminError(req, res, err, { action: 'USER_CREATE', targetType: 'user' });
    }
  });

  router.patch('/users/:uid', requirePermission('users.edit'), async (req: Request, res: Response) => {
    const parsed = adminUpdateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user update payload.', requestId: req.requestId });
      return;
    }

    try {
      const user = await updateManagedUser({
        actor: req.authUser!,
        uid: req.params.uid,
        ...parsed.data,
        req,
      });
      res.json({ user });
    } catch (err) {
      handleAdminError(req, res, err, {
        action: 'USER_UPDATE',
        targetType: 'user',
        targetId: req.params.uid,
      });
    }
  });

  router.patch(
    '/users/:uid/team-lead',
    requirePermission('users.edit'),
    async (req: Request, res: Response) => {
      const parsed = adminAssignTeamLeadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid team lead assignment payload.',
          requestId: req.requestId,
        });
        return;
      }

      try {
        const user = await assignCounselorToTeamLead({
          actor: req.authUser!,
          counselorUid: req.params.uid,
          teamLeadUid: parsed.data.teamLeadUid,
          req,
        });
        res.json({ user });
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'TEAM_LEAD_ASSIGN',
          targetType: 'user',
          targetId: req.params.uid,
        });
      }
    }
  );

  router.post(
    '/users/:uid/disable',
    requirePermission('users.disable'),
    async (req: Request, res: Response) => {
      try {
        const user = await setUserDisabledState({
          actor: req.authUser!,
          uid: req.params.uid,
          disabled: true,
          req,
        });
        res.json({ user });
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'USER_DISABLE',
          targetType: 'user',
          targetId: req.params.uid,
        });
      }
    }
  );

  router.post(
    '/users/:uid/enable',
    requirePermission('users.disable'),
    async (req: Request, res: Response) => {
      try {
        const user = await setUserDisabledState({
          actor: req.authUser!,
          uid: req.params.uid,
          disabled: false,
          req,
        });
        res.json({ user });
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'USER_ENABLE',
          targetType: 'user',
          targetId: req.params.uid,
        });
      }
    }
  );

  router.delete(
    '/users/:uid',
    requirePermission('users.delete'),
    requireRecentAuth(),
    async (req: Request, res: Response) => {
      const parsed = adminDeleteUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Explicit email confirmation is required to delete a user account.',
          requestId: req.requestId,
        });
        return;
      }

      try {
        const result = await deleteUserPreservingRecords({
          actor: req.authUser!,
          uid: req.params.uid,
          confirmEmail: parsed.data.confirmEmail,
          reassignToUid: parsed.data.reassignToUid,
          req,
        });
        res.json(result);
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'USER_DELETE',
          targetType: 'user',
          targetId: req.params.uid,
        });
      }
    }
  );

  router.post(
    '/users/:uid/promote',
    requireSuperAdmin,
    requirePermission('admins.promote'),
    requireRecentAuth(),
    async (req: Request, res: Response) => {
      const parsed = adminPromoteSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid admin promotion payload.', requestId: req.requestId });
        return;
      }

      try {
        const user = await promoteUserToAdmin({
          actor: req.authUser!,
          uid: req.params.uid,
          role: parsed.data.role,
          permissions: parsed.data.permissions,
          institutionId: parsed.data.institutionId,
          reason: parsed.data.reason,
          req,
        });
        res.json({ user });
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'ADMIN_PROMOTE',
          targetType: 'user',
          targetId: req.params.uid,
        });
      }
    }
  );

  router.post(
    '/users/:uid/demote',
    requireSuperAdmin,
    requirePermission('admins.demote'),
    requireRecentAuth(),
    async (req: Request, res: Response) => {
      const parsed = adminDemoteSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid admin demotion payload.', requestId: req.requestId });
        return;
      }

      try {
        const user = await demoteAdminUser({
          actor: req.authUser!,
          uid: req.params.uid,
          nextRole: parsed.data.nextRole,
          revokeTokens: parsed.data.revokeTokens,
          reason: parsed.data.reason,
          req,
        });
        res.json({ user });
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'ADMIN_DEMOTE',
          targetType: 'user',
          targetId: req.params.uid,
        });
      }
    }
  );

  router.patch(
    '/users/:uid/permissions',
    requireSuperAdmin,
    requirePermission('settings.manage'),
    requireRecentAuth(),
    async (req: Request, res: Response) => {
      const parsed = adminUpdatePermissionsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid permissions payload.', requestId: req.requestId });
        return;
      }

      try {
        const user = await updateAdminPermissions({
          actor: req.authUser!,
          uid: req.params.uid,
          permissions: parsed.data.permissions,
          req,
        });
        res.json({ user });
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'PERMISSIONS_UPDATE',
          targetType: 'user',
          targetId: req.params.uid,
        });
      }
    }
  );

  router.get(
    '/institutions',
    requirePermission('institutions.view'),
    async (req: Request, res: Response) => {
      try {
        const institutions = await listInstitutions(req.authUser!);
        res.json({ institutions });
      } catch (err) {
        handleAdminError(req, res, err);
      }
    }
  );

  router.post(
    '/institutions',
    requirePermission('institutions.create'),
    async (req: Request, res: Response) => {
      const parsed = adminCreateInstitutionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid institution payload.', requestId: req.requestId });
        return;
      }

      try {
        const institution = await createInstitution({
          actor: req.authUser!,
          name: parsed.data.name,
          code: parsed.data.code,
          campuses: parsed.data.campuses,
          contactEmail: parsed.data.contactEmail,
          adminUids: parsed.data.adminUids,
          req,
        });
        res.status(201).json({ institution });
      } catch (err) {
        handleAdminError(req, res, err, { action: 'INSTITUTION_CREATE', targetType: 'institution' });
      }
    }
  );

  router.patch(
    '/institutions/:id',
    requirePermission('institutions.edit'),
    async (req: Request, res: Response) => {
      const parsed = adminUpdateInstitutionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid institution update payload.', requestId: req.requestId });
        return;
      }

      try {
        const institution = await updateInstitution({
          actor: req.authUser!,
          id: req.params.id,
          patch: parsed.data,
          req,
        });
        res.json({ institution });
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'INSTITUTION_UPDATE',
          targetType: 'institution',
          targetId: req.params.id,
        });
      }
    }
  );

  router.get('/invitations', requirePermission('users.view'), async (req: Request, res: Response) => {
    try {
      const invitations = await listInvitations(req.authUser!);
      res.json({ invitations });
    } catch (err) {
      handleAdminError(req, res, err);
    }
  });

  router.post(
    '/invitations',
    requirePermission('users.create'),
    async (req: Request, res: Response) => {
      const parsed = adminCreateInvitationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid invitation payload.', requestId: req.requestId });
        return;
      }

      try {
        const result = await createInvitationOrUser({
          actor: req.authUser!,
          name: parsed.data.name,
          email: parsed.data.email,
          institutionId: parsed.data.institutionId ?? null,
          centerIds: parsed.data.centerIds,
          designation: parsed.data.designation,
          teamLeadUid: parsed.data.teamLeadUid,
          role: parsed.data.role,
          permissions: parsed.data.permissions,
          provisionMethod: 'invite',
          expiresInDays: parsed.data.expiresInDays,
          req,
        });
        res.status(201).json(result);
      } catch (err) {
        handleAdminError(req, res, err, { action: 'INVITATION_CREATE', targetType: 'invitation' });
      }
    }
  );

  router.post(
    '/invitations/:id/resend',
    requirePermission('users.create'),
    async (req: Request, res: Response) => {
      try {
        const result = await resendInvitation({ actor: req.authUser!, id: req.params.id, req });
        res.json(result);
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'INVITATION_RESEND',
          targetType: 'invitation',
          targetId: req.params.id,
        });
      }
    }
  );

  router.post(
    '/invitations/:id/revoke',
    requirePermission('users.edit'),
    async (req: Request, res: Response) => {
      try {
        const result = await revokeInvitation({ actor: req.authUser!, id: req.params.id, req });
        res.json(result);
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'INVITATION_REVOKE',
          targetType: 'invitation',
          targetId: req.params.id,
        });
      }
    }
  );

  router.get(
    '/audit-logs',
    requirePermission('audit_logs.view'),
    async (req: Request, res: Response) => {
      try {
        const rawLimit = Number(req.query.limit ?? 100);
        const limitCount = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 250) : 100;
        const logs = await listAuditLogs(req.authUser!, limitCount);
        res.json({ logs });
      } catch (err) {
        handleAdminError(req, res, err);
      }
    }
  );

  router.get('/settings', requirePermission('settings.manage'), async (req: Request, res: Response) => {
    try {
      const settings = await getPlatformSecuritySettings();
      res.json({ settings });
    } catch (err) {
      handleAdminError(req, res, err);
    }
  });

  router.patch(
    '/settings',
    requireSuperAdmin,
    requirePermission('settings.manage'),
    requireRecentAuth(),
    async (req: Request, res: Response) => {
      const parsed = platformSecuritySettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid security settings payload.', requestId: req.requestId });
        return;
      }

      try {
        const settings = await updatePlatformSecuritySettings({
          actor: req.authUser!,
          patch: parsed.data,
          req,
        });
        res.json({ settings });
      } catch (err) {
        handleAdminError(req, res, err, {
          action: 'SECURITY_SETTINGS_UPDATE',
          targetType: 'platformConfig',
          targetId: 'security',
        });
      }
    }
  );

  return router;
}
