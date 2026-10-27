import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startStubOpenAI } from '../helpers/stub-openai.js';
import { makeJpeg } from '../helpers/images.js';
import { sha256Hex } from '../../lib/tokens.js';
import { FIXED_DISCLAIMER } from '../../domain/explanations.js';
import { getHealthTips } from '../../domain/health-tips.js';
import { NoCreditsError, ProviderError } from '../../lib/errors.js';
import { buildContext } from '../helpers/context.js';
import { insertBareUser } from '../helpers/fixtures.js';

let stub;
let jpeg;
before(async () => {
  stub = await startStubOpenAI();
  jpeg = await makeJpeg();
});
after(() => stub.close());

let fx;
beforeEach(() => {
  stub.reset();
  const { db, context } = buildContext({
    stubUrl: stub.url,
    env: { OPENAI_API_KEY: 'sk-test-1234', OPENAI_REASONING_EFFORT: 'low', OPENAI_TIMEOUT_MS: '5000' },
  });
  const { settings, versionsService: versions, users, credits, analyses, analysisService: service } = context;
  const makeUser = (email, role) => users.byId(insertBareUser(db, { email, role }));
  fx = { db, settings, versions, credits, analyses, service, makeUser };
});

const run = (user, over = {}) => {
  const reservation = fx.service.reserve(user);
  return fx.service
    .run({ user, sampleType: 'urine', jpeg, source: 'front', reservation, ...over })
    .then((row) => ({ row, reservation }));
};

test('successful run stores sha, refs, model, explanations snapshot and attaches ledger', async () => {
  const u = fx.makeUser('a@x.com', 'user');
  fx.credits.grant({ userId: u.id, amount: 2 });
  const { row, reservation } = await run(u);
  assert.equal(row.instructions_sha256, sha256Hex(stub.requests[0].instructions));
  assert.equal(row.shared_ref, 'code:shared_rules_v2');
  assert.equal(row.sample_ref, 'code:urine_color_v2');
  assert.equal(row.explanations_ref, 'code:explanations_v3');
  assert.equal(row.model_name, 'gpt-6-luna');
  assert.equal(row.possible_explanations.disclaimer, FIXED_DISCLAIMER);
  assert.equal(row.sample_detected, true);
  assert.equal(row.user_id, u.id);
  assert.equal(fx.credits.balance(u.id), 1);
  const entry = fx.credits.ledger(u.id).find((e) => e.id === reservation.entryId);
  assert.equal(entry.analysis_id, row.id);
  assert.notEqual(entry.settled_at, null, 'success settles the reserve');
});

test('a saved analysis carries the health tips for its category', async () => {
  const u = fx.makeUser('tips@x.com', 'user');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const { row } = await run(u);
  assert.deepEqual(row.health_tips, getHealthTips('urine', row.classification));
});

test('config is resolved at run time, after reserve', async () => {
  const u = fx.makeUser('a@x.com', 'user');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const reservation = fx.service.reserve(u);
  fx.versions.save({ block: 'prompt_urine', body: 'NEW URINE TEXT', message: 'm' });
  fx.settings.set('override_prompt_urine', true);
  const row = await fx.service.run({ user: u, sampleType: 'urine', jpeg, source: 'queue', reservation });
  assert.equal(row.sample_ref, 'admin:v1');
  assert.match(stub.requests[0].instructions, /NEW URINE TEXT/);
  assert.equal(row.source, 'queue');
});

test('provider failure then release restores balance; run does not refund itself', async () => {
  const u = fx.makeUser('a@x.com', 'user');
  fx.credits.grant({ userId: u.id, amount: 1 });
  stub.respondWith(() => ({ status: 500, json: { error: { message: 'boom', type: 'server_error' } } }));
  const reservation = fx.service.reserve(u);
  assert.equal(fx.credits.balance(u.id), 0);
  await assert.rejects(
    fx.service.run({ user: u, sampleType: 'urine', jpeg, source: 'front', reservation }),
    ProviderError,
  );
  assert.equal(fx.credits.balance(u.id), 0);
  fx.service.release(u, reservation);
  assert.equal(fx.credits.balance(u.id), 1);
  assert.equal(fx.analyses.all({}).length, 0);
});

test('admin run writes no ledger rows', async () => {
  const a = fx.makeUser('admin@x.com', 'admin');
  assert.equal(fx.service.reserve(a), null);
  const row = await fx.service.run({ user: a, sampleType: 'stool', jpeg, source: 'front', reservation: null });
  assert.equal(row.sample_type, 'stool');
  assert.equal(fx.credits.ledger(a.id).length, 0);
  fx.service.release(a, null);
  assert.equal(fx.credits.ledger(a.id).length, 0);
});

test('a logging failure after saving does not fail the run or undo the settled reserve', async () => {
  const { db, context } = buildContext({
    stubUrl: stub.url,
    logger: {
      info() {
        throw new Error('log sink down');
      },
      warn() {},
      error() {},
    },
  });
  const u = context.users.byId(insertBareUser(db, { email: 'a@x.com' }));
  context.credits.grant({ userId: u.id, amount: 1 });
  const reservation = context.analysisService.reserve(u);
  const row = await context.analysisService.run({ user: u, sampleType: 'urine', jpeg, source: 'front', reservation });
  assert.equal(row.user_id, u.id);
  assert.equal(context.credits.balance(u.id), 0);
  const entry = context.credits.ledger(u.id).find((e) => e.id === reservation.entryId);
  assert.equal(entry.analysis_id, row.id);
  assert.notEqual(entry.settled_at, null);
  assert.throws(() => context.analysisService.release(u, reservation), /is settled/);
  assert.equal(context.credits.balance(u.id), 0);
});

test('analyzeNow charges one credit and settles it against the saved analysis', async () => {
  const u = fx.makeUser('a@x.com', 'user');
  fx.credits.grant({ userId: u.id, amount: 2 });
  const row = await fx.service.analyzeNow({ user: u, sampleType: 'stool', jpeg, source: 'front' });
  assert.equal(row.user_id, u.id);
  assert.equal(row.sample_type, 'stool');
  assert.equal(row.source, 'front');
  assert.equal(fx.credits.balance(u.id), 1);
  const reserve = fx.credits.ledger(u.id).find((e) => e.analysis_id === row.id);
  assert.ok(reserve, 'the reserve is linked to the analysis');
  assert.notEqual(reserve.settled_at, null, 'success settles the reserve');
});

test('analyzeNow does not charge an admin', async () => {
  const a = fx.makeUser('admin@x.com', 'admin');
  const row = await fx.service.analyzeNow({ user: a, sampleType: 'urine', jpeg, source: 'front' });
  assert.equal(row.user_id, a.id);
  assert.equal(fx.credits.ledger(a.id).length, 0);
});

test('analyzeNow refunds the credit when the run fails before saving, and rethrows', async () => {
  const u = fx.makeUser('a@x.com', 'user');
  fx.credits.grant({ userId: u.id, amount: 1 });
  stub.respondWith(() => ({ status: 500, json: { error: { message: 'boom', type: 'server_error' } } }));
  await assert.rejects(fx.service.analyzeNow({ user: u, sampleType: 'urine', jpeg, source: 'front' }), ProviderError);
  assert.equal(fx.credits.balance(u.id), 1);
  assert.equal(fx.analyses.all({}).length, 0);
});

test('analyzeNow with no credits throws NoCreditsError and never calls the model', async () => {
  const u = fx.makeUser('a@x.com', 'user');
  await assert.rejects(fx.service.analyzeNow({ user: u, sampleType: 'urine', jpeg, source: 'front' }), NoCreditsError);
  assert.equal(stub.requests.length, 0);
  assert.equal(fx.credits.ledger(u.id).length, 0);
});

test('analyzeNow keeps the credit spent when logging fails after the analysis is saved', async () => {
  const { db, context } = buildContext({
    stubUrl: stub.url,
    logger: {
      info() {
        throw new Error('log sink down');
      },
      warn() {},
      error() {},
    },
  });
  const u = context.users.byId(insertBareUser(db, { email: 'a@x.com' }));
  context.credits.grant({ userId: u.id, amount: 1 });
  const row = await context.analysisService.analyzeNow({ user: u, sampleType: 'urine', jpeg, source: 'front' });
  assert.equal(row.user_id, u.id);
  assert.equal(context.credits.balance(u.id), 0);
  const reserve = context.credits.ledger(u.id).find((e) => e.analysis_id === row.id);
  assert.notEqual(reserve.settled_at, null);
});

test('analyzeNow rolls back the saved analysis and refunds when settling the reserve throws', async () => {
  const u = fx.makeUser('a@x.com', 'user');
  fx.credits.grant({ userId: u.id, amount: 1 });
  fx.credits.attachAnalysis = () => {
    throw new Error('SQLITE_BUSY');
  };
  await assert.rejects(fx.service.analyzeNow({ user: u, sampleType: 'urine', jpeg, source: 'front' }), /SQLITE_BUSY/);
  assert.equal(fx.analyses.all({}).length, 0, 'no result is kept without a settled reserve');
  assert.equal(fx.credits.balance(u.id), 1);
  assert.equal(fx.credits.ledger(u.id).filter((e) => e.reason === 'refund').length, 1);
});

test('analyzeNow rolls back the saved analysis and refunds when the reserve cannot be settled', async () => {
  const u = fx.makeUser('a@x.com', 'user');
  fx.credits.grant({ userId: u.id, amount: 1 });
  fx.credits.attachAnalysis = () => false;
  await assert.rejects(
    fx.service.analyzeNow({ user: u, sampleType: 'urine', jpeg, source: 'front' }),
    /could not be settled/,
  );
  assert.equal(fx.analyses.all({}).length, 0, 'no result is kept without a settled reserve');
  assert.equal(fx.credits.balance(u.id), 1);
  assert.equal(fx.credits.ledger(u.id).filter((e) => e.reason === 'refund').length, 1);
});
