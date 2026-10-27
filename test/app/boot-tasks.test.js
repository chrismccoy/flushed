import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertStoredKeyUsable,
  purgeExpiredTrash,
  purgeOldShareViews,
  refundOrphanedFrontReserves,
  runBootTasks,
  runHousekeeping,
  startHousekeepingTimer,
} from '../../app/boot-tasks.js';
import { createAppContext } from '../../app/context.js';
import { createSettingsRepository } from '../../db/settings.repository.js';
import { createSharesRepository } from '../../db/shares.repository.js';
import { hashToken } from '../../lib/tokens.js';
import { MS_PER_DAY as DAY } from '../../lib/time.js';
import { freshDb } from '../helpers/db.js';
import { buildContext, insertUser, testConfig } from '../helpers/context.js';
import {
  analysisRow,
  earlier,
  ENV_ADMIN,
  insertAnalysis,
  later,
  mockIntervals,
  recordingLogger,
} from '../helpers/fixtures.js';

function purgeDeps(context, extra = {}) {
  const { config, analyses, logger } = context;
  return { retentionDays: config.trash.retentionDays, analyses, logger, ...extra };
}

const KEY = 'a'.repeat(64);

test('production refuses to start with a stored key and no SETTINGS_ENC_KEY', () => {
  const settings = createSettingsRepository(freshDb());
  settings.set('openai_api_key_enc', 'v1:abc');
  assert.throws(
    () => assertStoredKeyUsable({ config: testConfig({ NODE_ENV: 'production' }), settings }),
    /SETTINGS_ENC_KEY/,
  );
});

test('the stored-key check passes otherwise', () => {
  const stored = createSettingsRepository(freshDb());
  stored.set('openai_api_key_enc', 'v1:abc');
  const blank = createSettingsRepository(freshDb());
  blank.set('openai_api_key_enc', '');
  const none = createSettingsRepository(freshDb());

  assertStoredKeyUsable({ config: testConfig({ NODE_ENV: 'production', SETTINGS_ENC_KEY: KEY }), settings: stored });
  assertStoredKeyUsable({ config: testConfig({ NODE_ENV: 'development' }), settings: stored });
  assertStoredKeyUsable({ config: testConfig({ NODE_ENV: 'production' }), settings: blank });
  assertStoredKeyUsable({ config: testConfig({ NODE_ENV: 'production' }), settings: none });
});

test('boot refunds a front-page reserve a restart interrupted, once, and leaves queue reserves to recover()', async () => {
  const { db, config, context: before } = buildContext();
  const user = await insertUser(before, { credits: 3 });
  const other = await insertUser(before, { credits: 1 });

  before.analysisService.reserve(user);
  const settled = before.analysisService.reserve(user);
  const aid = before.analyses.insert(analysisRow(user.id, { source: 'front' }));
  before.credits.attachAnalysis(settled.entryId, aid);
  before.analyses.trashOwned(aid, user.id);
  before.analyses.purgeOwned(aid, user.id);
  const jobId = before.jobs.insert({ userId: other.id, sampleType: 'urine' });
  before.analysisService.reserve(other, { jobId });
  assert.equal(before.credits.balance(user.id), 1);
  assert.equal(before.credits.balance(other.id), 0);

  const { logger, warn: warnings } = recordingLogger();
  const after = createAppContext({ config, db, logger });

  assert.equal(refundOrphanedFrontReserves({ db, credits: after.credits, logger }), 1);
  assert.equal(after.credits.balance(user.id), 2, 'only the unsettled front reserve is refunded');
  assert.equal(after.credits.balance(other.id), 0, 'the queue reserve is left to recover()');
  assert.deepEqual(warnings, [['refunded front-page credits interrupted by restart', { count: 1 }]]);

  await runBootTasks(after);
  assert.equal(after.credits.balance(user.id), 2, 'second run is idempotent');
  assert.equal(after.credits.balance(other.id), 1, 'recover() refunds the queue reserve');
  assert.equal(after.jobs.byId(jobId).status, 'failed');
  assert.equal(refundOrphanedFrontReserves({ db, credits: after.credits, logger }), 0);
  assert.equal(after.credits.ledger(user.id).filter((r) => r.reason === 'refund').length, 1);
});

test('boot tasks sweep expired sessions and keep live ones', async () => {
  const { db, context } = buildContext();
  const user = await insertUser(context);
  const expired = context.sessions.create(user.id, earlier());
  const live = context.sessions.create(user.id, later());
  await runBootTasks(context);
  const tokens = db
    .prepare('SELECT token FROM sessions ORDER BY token')
    .all()
    .map((r) => r.token);
  assert.deepEqual(tokens, [hashToken(live.token)]);
  assert.ok(!tokens.includes(hashToken(expired.token)));
});

test('runBootTasks syncs the env admin when configured', async () => {
  const { context } = buildContext({
    env: { ADMIN_EMAIL: ENV_ADMIN.email, ADMIN_PASSWORD: ENV_ADMIN.password },
  });
  await runBootTasks(context);
  assert.equal(context.users.byEmail(ENV_ADMIN.email).role, 'admin');
});

test('purgeExpiredTrash removes results trashed more than TRASH_RETENTION_DAYS ago, keeps newer and live ones', async () => {
  const { logger, info: infos } = recordingLogger();
  const { context } = buildContext({ env: { TRASH_RETENTION_DAYS: '10' }, logger });
  const user = await insertUser(context);
  const other = await insertUser(context);
  const now = new Date('2026-10-27T12:00:00.000Z');
  const old = insertAnalysis(context, user.id);
  const othersOld = insertAnalysis(context, other.id);
  const justInside = insertAnalysis(context, user.id);
  const recent = insertAnalysis(context, user.id);
  const live = insertAnalysis(context, user.id);
  context.analyses.trashOwned(old, user.id, new Date(now.getTime() - 30 * DAY));
  context.analyses.trashOwned(othersOld, other.id, new Date(now.getTime() - 10 * DAY - 1));
  context.analyses.trashOwned(justInside, user.id, new Date(now.getTime() - 10 * DAY));
  context.analyses.trashOwned(recent, user.id, new Date(now.getTime() - DAY));

  assert.equal(purgeExpiredTrash(purgeDeps(context, { now: () => now })), 2);
  assert.equal(context.analyses.byIdIncludingTrashed(old), null);
  assert.equal(context.analyses.byIdIncludingTrashed(othersOld), null);
  assert.ok(context.analyses.byIdIncludingTrashed(justInside).deleted_at);
  assert.ok(context.analyses.byIdIncludingTrashed(recent).deleted_at);
  assert.equal(context.analyses.byId(live).id, live);
  assert.deepEqual(infos, [['purged expired results from trash', { count: 2 }]]);

  assert.equal(purgeExpiredTrash(purgeDeps(context, { now: () => now })), 0);
  assert.equal(infos.length, 1, 'nothing is logged when nothing was purged');
  assert.equal(purgeExpiredTrash(purgeDeps(context, { now: () => new Date(now.getTime() + DAY) })), 1);
  assert.ok(context.analyses.byIdIncludingTrashed(recent));
});

test('purgeExpiredTrash uses the default 30-day retention and the real clock', async () => {
  const { context } = buildContext();
  const user = await insertUser(context);
  const old = insertAnalysis(context, user.id);
  const young = insertAnalysis(context, user.id);
  context.analyses.trashOwned(old, user.id, new Date(Date.now() - 31 * DAY));
  context.analyses.trashOwned(young, user.id, new Date(Date.now() - 29 * DAY));
  assert.equal(purgeExpiredTrash(purgeDeps(context)), 1);
  assert.equal(context.analyses.byIdIncludingTrashed(old), null);
  assert.ok(context.analyses.byIdIncludingTrashed(young));
});

test('runBootTasks purges expired trash', async () => {
  const { context } = buildContext();
  const user = await insertUser(context);
  const old = insertAnalysis(context, user.id);
  context.analyses.trashOwned(old, user.id, new Date(Date.now() - 40 * DAY));
  await runBootTasks(context);
  assert.equal(context.analyses.byIdIncludingTrashed(old), null);
});

test('runBootTasks purges with the clock passed in its options', async () => {
  const { context } = buildContext();
  const user = await insertUser(context);
  const recent = insertAnalysis(context, user.id);
  context.analyses.trashOwned(recent, user.id, new Date(Date.now() - DAY));
  await runBootTasks(context, { now: () => new Date(Date.now() - 2 * DAY) });
  assert.ok(context.analyses.byIdIncludingTrashed(recent), 'kept as of two days ago');
  await runBootTasks(context, { now: () => new Date(Date.now() + 60 * DAY) });
  assert.equal(context.analyses.byIdIncludingTrashed(recent), null, 'purged as of 60 days ahead');
});

test("startHousekeepingTimer purges on every tick with its clock, is unref'd, and stop() ends it", async (t) => {
  const { context } = buildContext();
  const user = await insertUser(context);
  let now = new Date('2026-10-27T00:00:00.000Z');
  const a = insertAnalysis(context, user.id);
  const b = insertAnalysis(context, user.id);
  context.analyses.trashOwned(a, user.id, new Date('2026-09-01T00:00:00.000Z'));
  context.analyses.trashOwned(b, user.id, new Date('2026-10-20T00:00:00.000Z'));

  const real = startHousekeepingTimer(purgeDeps(context, { intervalMs: 60_000, now: () => now }));
  assert.equal(real.handle.hasRef(), false, 'never keeps the process alive');
  real.stop();
  mockIntervals(t);
  const timer = startHousekeepingTimer(purgeDeps(context, { intervalMs: 10, now: () => now }));
  mock.timers.tick(9);
  assert.ok(context.analyses.byIdIncludingTrashed(a), 'nothing runs before the first tick');
  mock.timers.tick(1);
  assert.equal(context.analyses.byIdIncludingTrashed(a), null);
  assert.ok(context.analyses.byIdIncludingTrashed(b));
  timer.stop();
  now = new Date('2026-12-31T00:00:00.000Z');
  mock.timers.tick(50);
  assert.ok(context.analyses.byIdIncludingTrashed(b), 'no tick after stop()');
  timer.stop();
});

test('a failing purge tick is logged, not thrown', async (t) => {
  const { logger, error: errors } = recordingLogger();
  const { context } = buildContext({ logger });
  const broken = {
    ...context,
    analyses: {
      purgeTrashedBefore() {
        throw new Error('database is locked');
      },
    },
  };
  mockIntervals(t);
  const timer = startHousekeepingTimer(purgeDeps(broken, { intervalMs: 10 }));
  mock.timers.tick(10);
  mock.timers.tick(10);
  timer.stop();
  assert.equal(errors.length, 2, 'every failing tick is logged and the timer keeps running');
  assert.equal(errors[0][0], 'trash purge failed');
});

async function sharedResult(context) {
  const user = await insertUser(context);
  const analysisId = insertAnalysis(context, user.id);
  context.sharesService.share(user.id, analysisId);
  const shareId = context.shares.liveForAnalysis(analysisId).id;
  const viewAt = (at) => createSharesRepository(context.db, { now: () => at }).recordView(shareId, { ip: '1.2.3.4' });
  return { shareId, viewAt };
}

test('purge deletes old views, keeps the click total', async () => {
  const { logger, info: infos } = recordingLogger();
  const { context } = buildContext({ logger });
  const { shareId, viewAt } = await sharedResult(context);
  const day0 = new Date('2026-01-01T00:00:00.000Z');
  viewAt(day0);
  viewAt(new Date(day0.getTime() + DAY));

  const deps = { retentionDays: 90, shares: context.shares, logger };
  assert.equal(purgeOldShareViews({ ...deps, now: () => new Date(day0.getTime() + 90 * DAY) }), 0, 'day 90: kept');
  assert.equal(purgeOldShareViews({ ...deps, now: () => new Date(day0.getTime() + 91 * DAY) }), 1);
  assert.equal(context.shares.views(shareId).length, 1, 'the day-1 view is exactly 90 days old and stays');
  assert.equal(context.shares.byId(shareId).view_count, 2, 'the click total is kept');
  assert.deepEqual(infos, [['purged old share views', { count: 1 }]]);

  assert.equal(purgeOldShareViews({ ...deps, now: () => new Date(day0.getTime() + 92 * DAY) }), 1);
  assert.equal(context.shares.views(shareId).length, 0);
  assert.equal(context.shares.byId(shareId).view_count, 2);
});

test('the share view purge uses the retention it is given', async () => {
  const { context } = buildContext();
  const { shareId, viewAt } = await sharedResult(context);
  const day0 = new Date('2026-01-01T00:00:00.000Z');
  viewAt(day0);
  const deps = { retentionDays: 10, shares: context.shares, now: () => new Date(day0.getTime() + 11 * DAY) };
  assert.equal(purgeOldShareViews(deps), 1);
  assert.equal(context.shares.views(shareId).length, 0);
});

test('runBootTasks purges share views older than 90 days', async () => {
  const { context } = buildContext();
  const { shareId, viewAt } = await sharedResult(context);
  viewAt(new Date(Date.now() - 91 * DAY));
  viewAt(new Date(Date.now() - 89 * DAY));
  await runBootTasks(context);
  assert.equal(context.shares.views(shareId).length, 1);
  assert.equal(context.shares.byId(shareId).view_count, 2);
});

test('the hourly timer also purges old share views on every tick', async (t) => {
  const { context } = buildContext();
  const { shareId, viewAt } = await sharedResult(context);
  viewAt(new Date('2026-01-01T00:00:00.000Z'));
  mockIntervals(t);
  const timer = startHousekeepingTimer(
    purgeDeps(context, { shares: context.shares, intervalMs: 10, now: () => new Date('2026-06-01T00:00:00.000Z') }),
  );
  mock.timers.tick(10);
  timer.stop();
  assert.equal(context.shares.views(shareId).length, 0);
});

test('a failing share view purge is logged and does not stop the Trash purge', async (t) => {
  const { logger, error: errors } = recordingLogger();
  const { context } = buildContext({ logger });
  const user = await insertUser(context);
  const old = insertAnalysis(context, user.id);
  context.analyses.trashOwned(old, user.id, new Date(Date.now() - 40 * DAY));
  const shares = {
    purgeViewsBefore() {
      throw new Error('database is locked');
    },
  };
  mockIntervals(t);
  const timer = startHousekeepingTimer(purgeDeps(context, { shares, intervalMs: 10 }));
  mock.timers.tick(10);
  timer.stop();
  assert.equal(context.analyses.byIdIncludingTrashed(old), null, 'trash was still purged');
  assert.deepEqual(
    errors.map(([message]) => message),
    ['share view purge failed'],
  );
});

test('runHousekeeping runs both purges once and returns their counts; without onError a failure throws', async () => {
  const { context } = buildContext();
  const { shareId, viewAt } = await sharedResult(context);
  const user = await insertUser(context);
  const old = insertAnalysis(context, user.id);
  const now = new Date('2026-10-27T00:00:00.000Z');
  context.analyses.trashOwned(old, user.id, new Date('2026-01-01T00:00:00.000Z'));
  viewAt(new Date('2026-01-01T00:00:00.000Z'));
  const counts = runHousekeeping(purgeDeps(context, { shares: context.shares, now: () => now }));
  assert.deepEqual(counts, { trash: 1, shareViews: 1 });
  assert.equal(context.analyses.byIdIncludingTrashed(old), null);
  assert.equal(context.shares.views(shareId).length, 0);
  assert.deepEqual(runHousekeeping(purgeDeps(context, { now: () => now })), { trash: 0, shareViews: 0 });

  const shares = {
    purgeViewsBefore() {
      throw new Error('database is locked');
    },
  };
  assert.throws(() => runHousekeeping(purgeDeps(context, { shares })), /database is locked/);
  const failures = [];
  const reported = runHousekeeping(
    purgeDeps(context, { shares, onError: (message, error) => failures.push([message, error.message]) }),
  );
  assert.deepEqual(reported, { trash: 0, shareViews: 0 });
  assert.deepEqual(failures, [['share view purge failed', 'database is locked']]);
});
