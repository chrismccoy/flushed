import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import ejs from 'ejs';
import { assertConfig, loadConfig } from './config/index.js';
import { PROJECT_ROOT, SCREENSHOTS_DIR } from './config/root.js';
import { openDatabase } from './db/database.js';
import { migrate } from './db/migrations.js';
import { createAppContext } from './app/context.js';
import { createLogger } from './lib/logger.js';
import { APP_LOCALS } from './routes/app-locals.js';
import { pageLocals } from './routes/request-locals.js';
import { BRAND } from './config/brand.js';
import { securityHeaders } from './routes/security-headers.js';
import { sessionMiddleware } from './routes/session.js';
import { csrf } from './routes/csrf.js';
import { requireUser } from './routes/guards.js';
import { errorHandler, notFoundHandler } from './routes/errors.js';
import { mountAdminRoutes, mountPublicRoutes, mountUserRoutes } from './routes/index.js';
import {
  HOUSEKEEPING_INTERVAL_MS,
  assertStoredKeyUsable,
  runBootTasks,
  startHousekeepingTimer,
} from './app/boot-tasks.js';
import { systemNow } from './lib/time.js';

const BODY_LIMIT = '64kb';

export function createApp(context) {
  const { config, logger, secret, now, authService, creditsService, resultsService, sharesService } = context;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.engine('ejs', ejs.__express);
  app.set('view engine', 'ejs');
  app.set('views', path.join(PROJECT_ROOT, 'views'));
  app.locals.brand = BRAND;
  Object.assign(app.locals, APP_LOCALS);

  app.use(securityHeaders());
  app.use(
    '/screenshots',
    (_req, res, next) => {
      res.set('X-Robots-Tag', 'noindex, nofollow');
      next();
    },
    express.static(SCREENSHOTS_DIR, { index: 'index.html' }),
  );
  app.use(express.static(path.join(PROJECT_ROOT, 'public'), { index: false }));
  app.get('/favicon.ico', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=86400').status(204).end();
  });
  app.use(express.urlencoded({ extended: false, limit: BODY_LIMIT }));
  app.use(express.json({ limit: BODY_LIMIT }));
  app.use(sessionMiddleware(authService));
  app.use(csrf({ secret, secure: config.session.cookieSecure, now }));
  app.use(pageLocals({ creditsService, resultsService, sharesService }));

  mountPublicRoutes(app, context);
  app.use(requireUser());
  mountUserRoutes(app, context);
  mountAdminRoutes(app, context);

  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return app;
}

export async function startServer({
  config = loadConfig(),
  logger = createLogger(),
  port,
  host,
  housekeepingIntervalMs = HOUSEKEEPING_INTERVAL_MS,
  now = systemNow,
} = {}) {
  assertConfig(config);
  const db = openDatabase(config.databasePath);
  const bindHost = host ?? config.host;
  let context;
  let server;
  try {
    migrate(db);
    context = createAppContext({ config, db, logger, now });
    assertStoredKeyUsable({ config, settings: context.settings });
    await runBootTasks(context, { now });
    const app = createApp(context);
    server = await new Promise((resolve, reject) => {
      const s = app.listen(port ?? config.port, bindHost, (error) => (error ? reject(error) : resolve(s)));
    });
  } catch (error) {
    db.close();
    throw error;
  }
  const shownHost = bindHost.includes(':') ? `[${bindHost}]` : bindHost;
  const address = config.publicUrl ?? `http://${shownHost}:${server.address().port}`;
  logger.info(`${BRAND.name} listening on ${address} (${config.env})`);
  const housekeeping = startHousekeepingTimer({
    retentionDays: config.trash.retentionDays,
    analyses: context.analyses,
    shares: context.shares,
    logger,
    now,
    intervalMs: housekeepingIntervalMs,
  });
  server.on('close', () => {
    housekeeping.stop();
    db.close();
  });
  return { server, context };
}

export function handleShutdownSignals(server, { logger, exit = (code) => process.exit(code), signals = process } = {}) {
  let stopping = false;
  const onSignal = (signal) => {
    if (stopping) {
      logger?.warn?.('second shutdown signal, exiting now', { signal });
      exit(1);
      return;
    }
    stopping = true;
    logger?.info?.('shutting down', { signal });
    server.close((error) => {
      if (error) logger?.error?.('shutdown failed', { error: error.message });
      exit(error ? 1 : 0);
    });
  };
  for (const signal of ['SIGTERM', 'SIGINT']) signals.on(signal, onSignal);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const logger = createLogger();
  startServer({ logger }).then(
    ({ server }) => handleShutdownSignals(server, { logger }),
    (error) => {
      logger.error('startup failed', { error: error.message, stack: error.stack, cause: error.cause?.message });
      process.exitCode = 1;
    },
  );
}
