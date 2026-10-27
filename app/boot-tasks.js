import { SETTING_KEYS } from '../domain/settings.js';
import { VIEW_RETENTION_DAYS } from '../domain/share-links.js';
import { MS_PER_DAY, MS_PER_HOUR, isoAfter, systemNow } from '../lib/time.js';
import { syncEnvAdmin } from './env-admin-sync.js';

export function assertStoredKeyUsable({ config, settings }) {
  if (!config.isProduction || config.secretsKey) return;
  if (settings.get(SETTING_KEYS.openaiApiKeyEnc)) {
    throw new Error(
      'A saved OpenAI API key exists but SETTINGS_ENC_KEY is not set. Set SETTINGS_ENC_KEY to the key it was saved with, then restart.',
    );
  }
}

export function refundOrphanedFrontReserves({ db, credits, logger }) {
  const rows = db.transaction(() => {
    const orphaned = credits.orphanedFrontReserves();
    for (const row of orphaned) credits.refund(row.user_id, row.id);
    return orphaned;
  })();
  if (rows.length) logger?.warn?.('refunded front-page credits interrupted by restart', { count: rows.length });
  return rows.length;
}

export const HOUSEKEEPING_INTERVAL_MS = MS_PER_HOUR;

export function purgeExpiredTrash({ retentionDays, analyses, logger, now = systemNow }) {
  const cutoff = isoAfter(now(), -retentionDays * MS_PER_DAY);
  const count = analyses.purgeTrashedBefore(cutoff);
  if (count) logger?.info?.('purged expired results from trash', { count });
  return count;
}

export function purgeOldShareViews({ retentionDays, shares, logger, now = systemNow }) {
  const count = shares.purgeViewsBefore(isoAfter(now(), -retentionDays * MS_PER_DAY));
  if (count) logger?.info?.('purged old share views', { count });
  return count;
}

export function runHousekeeping({ retentionDays, analyses, shares, logger, now = systemNow, onError }) {
  const attempt = (failure, purge) => {
    if (!onError) return purge();
    try {
      return purge();
    } catch (error) {
      onError(failure, error);
      return 0;
    }
  };
  const trash = attempt('trash purge failed', () => purgeExpiredTrash({ retentionDays, analyses, logger, now }));
  const shareViews = shares
    ? attempt('share view purge failed', () =>
        purgeOldShareViews({ retentionDays: VIEW_RETENTION_DAYS, shares, logger, now }),
      )
    : 0;
  return { trash, shareViews };
}

function logHousekeepingError(logger) {
  return (message, error) => logger?.error?.(message, { error: error.message });
}

export function startHousekeepingTimer({
  retentionDays,
  analyses,
  shares,
  logger,
  now = systemNow,
  intervalMs = HOUSEKEEPING_INTERVAL_MS,
}) {
  const onError = logHousekeepingError(logger);
  const handle = setInterval(
    () => runHousekeeping({ retentionDays, analyses, shares, logger, now, onError }),
    intervalMs,
  );
  handle.unref();
  return { handle, stop: () => clearInterval(handle) };
}

export async function runBootTasks(context, { now = systemNow } = {}) {
  const { config, db, queueService, credits, sessions, analyses, shares, users, resetTokens, logger } = context;
  queueService.recover();
  refundOrphanedFrontReserves({ db, credits, logger });
  sessions.sweep();
  const onError = logHousekeepingError(logger);
  runHousekeeping({ retentionDays: config.trash.retentionDays, analyses, shares, logger, now, onError });
  await syncEnvAdmin({ config, db, users, sessions, resetTokens, logger });
}
