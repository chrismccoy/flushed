import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from '../helpers/db.js';
import { defaultReply, startStubOpenAI } from '../helpers/stub-openai.js';
import { makeJpeg } from '../helpers/images.js';
import { buildContext } from '../helpers/context.js';
import { silentLogger } from '../helpers/constants.js';
import { insertBareUser, later } from '../helpers/fixtures.js';
import { ANALYSIS_FAILED_MESSAGE, NoCreditsError, QueueFullError } from '../../lib/errors.js';

const RESTART = 'Interrupted by restart; credit refunded.';

let stub;
let jpeg;
before(async () => {
  stub = await startStubOpenAI();
  jpeg = await makeJpeg();
});
after(() => stub.close());

function build(db, queueOverrides = {}, logger = silentLogger) {
  const { context } = buildContext({ db, stubUrl: stub.url, queue: queueOverrides, logger });
  const makeUser = (email, role = 'user') => context.users.byId(insertBareUser(db, { email, role }));
  return { ...context, makeUser };
}

let fx;
beforeEach(() => {
  stub.reset();
  fx = build(freshDb());
});

test('4th enqueue for one user throws QueueFullError and leaves the balance unchanged', async () => {
  fx = build(freshDb(), { concurrency: 0 });
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 5 });
  for (let i = 0; i < 3; i++) fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  assert.equal(fx.credits.balance(u.id), 2);
  assert.throws(() => fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg }), QueueFullError);
  assert.equal(fx.credits.balance(u.id), 2);
  assert.equal(fx.jobs.countActiveForUser(u.id), 3);
});

test('total cap counts every user', () => {
  fx = build(freshDb(), { concurrency: 0, maxTotal: 2 });
  const a = fx.makeUser('a@x.com', 'admin');
  const b = fx.makeUser('b@x.com', 'admin');
  fx.queueService.enqueue({ user: a, sampleType: 'urine', jpeg });
  fx.queueService.enqueue({ user: b, sampleType: 'stool', jpeg });
  assert.throws(() => fx.queueService.enqueue({ user: b, sampleType: 'stool', jpeg }), QueueFullError);
  assert.equal(fx.jobs.countActive(), 2);
});

test('no credits rolls back: no job row, nothing queued', () => {
  const u = fx.makeUser('a@x.com');
  assert.throws(() => fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg }), NoCreditsError);
  assert.equal(fx.jobs.countActive(), 0);
  assert.equal(fx.queueService.size(), 0);
});

test('concurrency 2: at most 2 provider requests are in flight', async () => {
  let inFlight = 0;
  let peak = 0;
  stub.respondWith(async (body) => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 40));
    inFlight--;
    return defaultReply(body);
  });
  const a = fx.makeUser('a@x.com', 'admin');
  const b = fx.makeUser('b@x.com', 'admin');
  const ids = [];
  for (const user of [a, a, a, b, b]) ids.push(fx.queueService.enqueue({ user, sampleType: 'urine', jpeg }));
  await fx.queueService.idle();
  assert.equal(stub.requests.length, 5);
  assert.equal(peak, 2);
  for (const id of ids) assert.equal(fx.jobs.byId(id).status, 'done');
});

test('completed job is done with analysis_id, credit spent, Map empty', async () => {
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const id = fx.queueService.enqueue({ user: u, sampleType: 'stool', jpeg });
  assert.equal(fx.jobs.byId(id).status, 'pending');
  assert.equal(fx.queueService.size(), 1);
  await fx.queueService.idle();
  const job = fx.jobs.byId(id);
  assert.equal(job.status, 'done');
  assert.ok(job.started_at);
  assert.ok(job.finished_at);
  const analysis = fx.analyses.byId(job.analysis_id);
  assert.equal(analysis.source, 'queue');
  assert.equal(analysis.sample_type, 'stool');
  assert.equal(fx.credits.balance(u.id), 0);
  const reserve = fx.credits.ledger(u.id).find((e) => e.reason === 'reserve');
  assert.equal(reserve.job_id, id);
  assert.equal(reserve.analysis_id, analysis.id);
  assert.notEqual(reserve.settled_at, null, 'a finished queued job settles its reserve');
  assert.equal(fx.queueService.size(), 0);
  assert.deepEqual(fx.jobs.activeForUser(u.id), []);
  assert.equal(fx.jobs.byIdForUser(id, u.id).id, id);
  assert.equal(fx.jobs.byIdForUser(id, u.id + 1), null);
});

test('failed job is failed with public copy, refunded once, Map empty', async () => {
  stub.respondWith(() => ({
    status: 500,
    json: { error: { message: 'secret provider detail', type: 'server_error' } },
  }));
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  assert.equal(fx.credits.balance(u.id), 0);
  await fx.queueService.idle();
  const job = fx.jobs.byId(id);
  assert.equal(job.status, 'failed');
  assert.equal(job.error, ANALYSIS_FAILED_MESSAGE);
  assert.equal(job.analysis_id, null);
  assert.equal(fx.credits.balance(u.id), 1);
  assert.equal(fx.credits.ledger(u.id).filter((e) => e.reason === 'refund').length, 1);
  assert.equal(fx.queueService.size(), 0);
});

test('recover on a new queue over the same db fails unfinished rows and refunds', () => {
  fx = build(freshDb(), { concurrency: 0 });
  const u = fx.makeUser('a@x.com');
  const admin = fx.makeUser('admin@x.com', 'admin');
  fx.credits.grant({ userId: u.id, amount: 2 });
  const j1 = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  const j2 = fx.queueService.enqueue({ user: u, sampleType: 'stool', jpeg });
  const j3 = fx.queueService.enqueue({ user: admin, sampleType: 'stool', jpeg });
  fx.jobs.setRunning(j2);
  assert.equal(fx.credits.balance(u.id), 0);

  const restarted = build(fx.db);
  assert.equal(restarted.queueService.size(), 0);
  restarted.queueService.recover();
  for (const id of [j1, j2, j3]) {
    const job = restarted.jobs.byId(id);
    assert.equal(job.status, 'failed');
    assert.equal(job.error, id === j3 ? 'Interrupted by restart.' : RESTART);
    assert.ok(job.finished_at);
  }
  assert.equal(restarted.credits.balance(u.id), 2);
  assert.equal(restarted.credits.ledger(admin.id).length, 0);
  assert.equal(restarted.credits.reserveEntryForJob(j1), null);
  assert.equal(restarted.jobs.countActive(), 0);
  restarted.queueService.recover();
  assert.equal(restarted.credits.balance(u.id), 2);
});

test('reserveEntryForJob returns the unrefunded reserve entry', () => {
  fx = build(freshDb(), { concurrency: 0 });
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  const entry = fx.credits.ledger(u.id).find((e) => e.reason === 'reserve');
  assert.equal(fx.credits.reserveEntryForJob(id), entry.id);
  assert.equal(fx.credits.reserveEntryForJob(9999), null);
});

test('removing a user with a queued job drops the job: idle resolves, the queue is empty, nothing is sent', async () => {
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  fx.usersService.remove(u.id);
  await fx.queueService.idle();
  assert.equal(fx.queueService.size(), 0);
  assert.equal(stub.requests.length, 0);
  assert.equal(fx.jobs.byId(id), null);
  assert.equal(fx.users.byId(u.id), null);
});

test('worker tolerates a job row that vanished before it ran', async () => {
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  fx.users.remove(u.id);
  await fx.queueService.idle();
  assert.equal(fx.queueService.size(), 0);
  assert.equal(stub.requests.length, 0);
});

test('disabled user: queued job is failed, refunded, never sent', async () => {
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  fx.sessions.create(u.id, later());
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  fx.usersService.disable(u.id);
  await fx.queueService.idle();
  assert.equal(stub.requests.length, 0);
  assert.equal(fx.jobs.byId(id).status, 'failed');
  assert.equal(fx.credits.balance(u.id), 1);
  assert.equal(fx.queueService.size(), 0);
  assert.equal(fx.db.prepare('SELECT COUNT(*) AS c FROM sessions WHERE user_id = ?').get(u.id).c, 0);
});

test('worker re-checks the user: disabled directly in the db is failed and refunded', async () => {
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  fx.users.setDisabled(u.id, true);
  await fx.queueService.idle();
  assert.equal(stub.requests.length, 0);
  assert.equal(fx.jobs.byId(id).status, 'failed');
  assert.equal(fx.credits.balance(u.id), 1);
  assert.equal(fx.queueService.size(), 0);
});

test('a failure after the analysis is saved leaves the job done and the credit spent', async () => {
  const logger = {
    ...silentLogger,
    info(message) {
      if (message === 'analysis saved') throw new Error('log sink down');
    },
  };
  fx = build(freshDb(), {}, logger);
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  await fx.queueService.idle();
  const job = fx.jobs.byId(id);
  assert.equal(job.status, 'done');
  assert.ok(fx.analyses.byId(job.analysis_id));
  assert.equal(fx.credits.balance(u.id), 0);
  assert.equal(fx.credits.ledger(u.id).filter((e) => e.reason === 'refund').length, 0);
});

test('a failed job and its refund roll back together', async () => {
  stub.respondWith(() => ({ status: 500, json: { error: { message: 'boom', type: 'server_error' } } }));
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  fx.credits.refund = () => {
    throw new Error('ledger write failed');
  };
  await fx.queueService.idle();
  assert.equal(fx.jobs.byId(id).status, 'running');
  assert.equal(fx.jobs.byId(id).error, null);
  assert.equal(fx.credits.balance(u.id), 0);
  assert.equal(fx.queueService.size(), 0);
});

test('an error marking the job done never fails or refunds a saved analysis', async () => {
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  fx.jobs.setDone = () => {
    throw new Error('disk full');
  };
  await fx.queueService.idle();
  assert.notEqual(fx.jobs.byId(id).status, 'failed');
  assert.equal(fx.analyses.all({}).length, 1);
  assert.equal(fx.credits.balance(u.id), 0);
  assert.equal(fx.credits.ledger(u.id).filter((e) => e.reason === 'refund').length, 0);
});

test('recover finishes a job whose result was saved but whose "done" write failed, without a refund', async () => {
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 2 });
  const saved = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  const setDone = fx.jobs.setDone;
  fx.jobs.setDone = () => {
    throw new Error('disk full');
  };
  await fx.queueService.idle();
  fx.jobs.setDone = setDone;
  assert.equal(fx.jobs.byId(saved).status, 'running');
  const analysisId = fx.analyses.all({})[0].id;

  fx = build(fx.db, { concurrency: 0 });
  const lost = fx.queueService.enqueue({ user: u, sampleType: 'stool', jpeg });
  assert.equal(fx.credits.balance(u.id), 0);

  const restarted = build(fx.db);
  assert.equal(restarted.queueService.recover(), 1, 'only the lost job counts as failed');
  const done = restarted.jobs.byId(saved);
  assert.equal(done.status, 'done');
  assert.equal(done.analysis_id, analysisId);
  assert.equal(done.error, null);
  assert.equal(restarted.jobs.byId(lost).status, 'failed');
  assert.equal(restarted.credits.balance(u.id), 1, 'the saved analysis stays paid; the lost job is refunded');
  assert.equal(restarted.credits.ledger(u.id).filter((e) => e.reason === 'refund').length, 1);
});

test('a job whose reserve cannot be settled is failed and refunded, with no saved analysis', async () => {
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  fx.credits.attachAnalysis = () => false;
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  await fx.queueService.idle();
  const job = fx.jobs.byId(id);
  assert.equal(job.status, 'failed');
  assert.equal(job.error, ANALYSIS_FAILED_MESSAGE);
  assert.equal(fx.analyses.all({}).length, 0);
  assert.equal(fx.credits.balance(u.id), 1);
  assert.equal(fx.credits.ledger(u.id).filter((e) => e.reason === 'refund').length, 1);
});
