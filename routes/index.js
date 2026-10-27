import { Router } from 'express';
import { requireAdmin } from './guards.js';
import { ADMIN_PREFIX } from '../config/paths.js';
import { linkOrigin } from './links.js';
import { createAuthRouter } from './pages/auth.js';
import { createInviteRouter } from './pages/invite.js';
import { createResetRouter } from './pages/reset.js';
import { createShareRouter } from './pages/share.js';
import { createAccountRouter } from './pages/account.js';
import { createFrontRouter } from './pages/front.js';
import { createDashboardRouter } from './pages/dashboard.js';
import { createJobsRouter } from './pages/jobs.js';
import { createHistoryRouter } from './pages/history.js';
import { createTrashRouter } from './pages/trash.js';
import { createAdminOverviewRouter } from './pages/admin/overview.js';
import { createAdminUsersRouter } from './pages/admin/users.js';
import { createAdminVersionsRouter } from './pages/admin/versions.js';
import { createAdminResultsRouter } from './pages/admin/results.js';
import { createAdminEvaluationRouter } from './pages/admin/evaluation.js';
import { createAdminSettingsRouter } from './pages/admin/settings.js';
import { createAdminSharesRouter } from './pages/admin/shares.js';
import { createAdminInvitesRouter } from './pages/admin/invites.js';

export function mountPublicRoutes(app, context) {
  const {
    authService,
    config,
    invitesService,
    resetService,
    sharesService,
    publicFormLimiter,
    loginIpLimiter,
    shareLimiter,
  } = context;
  const { session } = config;
  app.use(createAuthRouter({ authService, session, publicFormLimiter, loginIpLimiter }));
  app.use(createInviteRouter({ authService, session, invitesService, publicFormLimiter }));
  app.use(createResetRouter({ resetService, publicFormLimiter }));
  app.use(createShareRouter({ sharesService, shareLimiter }));
}

export function mountUserRoutes(app, context) {
  const {
    config,
    logger,
    analysisService,
    creditsService,
    resultsService,
    queueService,
    jobsService,
    authService,
    usersService,
    sharesService,
    settingsService,
    effectiveConfigService,
    analyzeLimiter,
  } = context;
  const { maxUploadBytes, session } = config;
  const publicUrl = linkOrigin(config);
  const retentionDays = config.trash.retentionDays;
  app.use(createFrontRouter({ maxUploadBytes, analysisService, creditsService, analyzeLimiter, logger }));
  app.use(createDashboardRouter({ maxUploadBytes, resultsService, queueService, jobsService, logger, analyzeLimiter }));
  app.use(createJobsRouter({ jobsService, resultsService }));
  app.use(createHistoryRouter({ publicUrl, resultsService, sharesService, settingsService, effectiveConfigService }));
  app.use(createTrashRouter({ retentionDays, resultsService, sharesService, effectiveConfigService }));
  app.use(createAccountRouter({ authService, usersService, session }));
}

export function mountAdminRoutes(app, context) {
  const {
    config,
    creditsService,
    usersService,
    resetService,
    invitesService,
    versionsService,
    effectiveConfigService,
    reviewService,
    resultsService,
    jobsService,
    settingsService,
    sharesService,
  } = context;
  const publicUrl = linkOrigin(config);
  const canCopyLinks = Boolean(config.secretsKey);
  const adminRouter = Router();
  adminRouter.use(createAdminOverviewRouter({ usersService, creditsService, resultsService, jobsService }));
  adminRouter.use(createAdminUsersRouter({ publicUrl, creditsService, usersService, resetService }));
  adminRouter.use(createAdminInvitesRouter({ publicUrl, canCopyLinks, invitesService }));
  adminRouter.use(createAdminVersionsRouter({ versionsService, effectiveConfigService }));
  adminRouter.use(createAdminResultsRouter({ resultsService, usersService, reviewService, effectiveConfigService }));
  adminRouter.use(createAdminSharesRouter({ publicUrl, sharesService, settingsService, effectiveConfigService }));
  adminRouter.use(createAdminEvaluationRouter({ reviewService }));
  adminRouter.use(createAdminSettingsRouter({ settingsService, effectiveConfigService }));
  app.use(ADMIN_PREFIX, requireAdmin(), adminRouter);
}
