import { randomBytes } from 'node:crypto';
import { createAnalysesRepository } from '../db/analyses.repository.js';
import { createCreditsRepository } from '../db/credits.repository.js';
import { createInvitesRepository } from '../db/invites.repository.js';
import { createJobsRepository } from '../db/jobs.repository.js';
import { createResetTokensRepository } from '../db/reset-tokens.repository.js';
import { createSharesRepository } from '../db/shares.repository.js';
import { createSessionsRepository } from '../db/sessions.repository.js';
import { createSettingsRepository } from '../db/settings.repository.js';
import { createUsersRepository } from '../db/users.repository.js';
import { createVersionsRepository } from '../db/versions.repository.js';
import { createRateLimitRepository } from '../db/rate-limit.repository.js';
import { createRateLimiter } from '../lib/rate-limit.js';
import { createLogger } from '../lib/logger.js';
import { createAnalysisService } from '../services/analysis.service.js';
import { createAuthService } from '../services/auth.service.js';
import { createEffectiveConfigService } from '../services/effective-config.service.js';
import { createInvitesService } from '../services/invites.service.js';
import { createSharesService } from '../services/shares.service.js';
import { createSettingsService } from '../services/settings.service.js';
import { createCreditsService } from '../services/credits.service.js';
import { createResultsService } from '../services/results.service.js';
import { createReviewService } from '../services/review.service.js';
import { createJobsService } from '../services/jobs.service.js';
import { createQueueService } from '../services/queue.service.js';
import { createResetService } from '../services/reset.service.js';
import { createUsersService } from '../services/users.service.js';
import { createVersionsService } from '../services/versions.service.js';
import { createVisionService } from '../services/vision.service.js';
import { systemNow } from '../lib/time.js';

const LOGIN_IP_FACTOR = 5;

function randomSecret(logger) {
  logger.warn(
    'SESSION_SECRET is not set: using a random secret for this process, so share links and open sign-in forms stop working after a restart.',
  );
  return randomBytes(32).toString('hex');
}


export function createAppContext({
  config,
  db,
  logger = createLogger(),
  makeClient,
  now = systemNow,
  secret: givenSecret,
} = {}) {
  if (!config) throw new TypeError('createAppContext needs a config');
  const secret = givenSecret === undefined ? config.session.secret || randomSecret(logger) : givenSecret;
  const renamedFrom = config.openai.modelRenamedFrom;
  if (renamedFrom) {
    logger.warn(`OPENAI_MODEL ${renamedFrom} was renamed; using ${config.openai.model}. Update .env.`);
  }
  const envAdminEmail = config.admin?.email ?? null;
  const users = createUsersRepository(db, { now });
  const sessions = createSessionsRepository(db, { now });
  const settings = createSettingsRepository(db, { now });
  const credits = createCreditsRepository(db, { now });
  const invites = createInvitesRepository(db, { now });
  const resetTokens = createResetTokensRepository(db, { now });
  const versions = createVersionsRepository(db, { now });
  const analyses = createAnalysesRepository(db, { now });
  const jobs = createJobsRepository(db, { now });
  const shares = createSharesRepository(db, { now });

  const authService = createAuthService({ users, sessions, sessionDays: config.session.days, envAdminEmail, now });
  const invitesService = createInvitesService({
    db,
    invites,
    users,
    authService,
    encKey: config.secretsKey,
    now,
  });
  const resetService = createResetService({
    db,
    resetTokens,
    authService,
    users,
    envAdminEmail,
    now,
  });
  const versionsService = createVersionsService({ versions });
  const effectiveConfigService = createEffectiveConfigService({ settings, versionsService, config, logger });
  const settingsService = createSettingsService({ db, settings, encKey: config.secretsKey });
  const creditsService = createCreditsService({ credits });
  const reviewService = createReviewService({ analyses });
  const resultsService = createResultsService({ analyses });
  const sharesService = createSharesService({ shares, resultsService, settingsService, secret });
  const visionService = createVisionService({ config, makeClient });
  const analysisService = createAnalysisService({
    db,
    credits,
    effectiveConfigService,
    visionService,
    analyses,
    logger,
  });
  const queueService = createQueueService({ db, analysisService, jobs, users, credits, config, logger });
  const jobsService = createJobsService({ jobs });
  const usersService = createUsersService({
    db,
    users,
    sessions,
    invites,
    queueService,
    envAdminEmail,
  });

  const rateLimits = createRateLimitRepository(db);
  const limiter = (max) => createRateLimiter({ repository: rateLimits, windowMs: config.rateLimit.windowMs, max, now });
  const publicFormLimiter = limiter(config.rateLimit.publicFormMax);
  const loginIpLimiter = limiter(LOGIN_IP_FACTOR * config.rateLimit.publicFormMax);
  const shareLimiter = limiter(config.rateLimit.shareMax);
  const analyzeLimiter = limiter(config.rateLimit.analyzeMax);

  return {
    config,
    logger,
    db,
    secret,
    now,
    users,
    sessions,
    settings,
    credits,
    invites,
    resetTokens,
    versions,
    analyses,
    jobs,
    shares,
    authService,
    invitesService,
    resetService,
    versionsService,
    effectiveConfigService,
    settingsService,
    creditsService,
    reviewService,
    resultsService,
    sharesService,
    visionService,
    analysisService,
    queueService,
    jobsService,
    usersService,
    rateLimits,
    publicFormLimiter,
    loginIpLimiter,
    shareLimiter,
    analyzeLimiter,
  };
}
