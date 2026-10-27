import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { countAttr, decodeEntities, olderHref, startApp, withApp } from '../helpers/http.js';
import { defaultReply } from '../helpers/stub-openai.js';
import { insertAnalysis, validResult } from '../helpers/fixtures.js';
import { NO_CREDITS_MESSAGE } from '../../lib/errors.js';
import { UPLOAD_PATHS } from '../../routes/upload-paths.js';
import { makeJpeg } from '../helpers/images.js';
import { FIXED_DISCLAIMER } from '../../domain/explanations.js';
import { assertChart } from '../helpers/chart.js';

const QUEUE_FULL = 'The queue is full. Try again in a minute.';

let app;
let jpeg;
before(async () => {
  app = await startApp({ RATE_LIMIT_ANALYZE_MAX: '1000' });
  jpeg = await makeJpeg();
});
after(() => app.close());
afterEach(async () => {
  await app.context.queueService.idle();
  app.stub.reset();
});

const QUEUE_PATH = UPLOAD_PATHS.queue;

async function queueOne(session, options) {
  const { res } = await app.upload(session, QUEUE_PATH, { file: jpeg, ...options });
  assert.equal(res.status, 303);
  const match = /^\/dashboard\/jobs\/(\d+)$/.exec(res.headers.get('location'));
  assert.ok(match, res.headers.get('location'));
  return Number(match[1]);
}

test('upload form renders with csrf field and multipart enctype', async () => {
  const s = await app.signedIn({ credits: 1 });
  const { res, html } = await app.get(s, '/dashboard/analyze');
  assert.equal(res.status, 200);
  assert.match(html, /enctype="multipart\/form-data"/);
  assert.match(html, /name="_csrf" value="[^"]+"/);
  assert.match(html, /name="image"/);
});

test('queued upload: meta refresh while running, result and no refresh once done', async () => {
  const s = await app.signedIn({ credits: 2 });
  const { promise: gate, resolve: release } = Promise.withResolvers();
  app.stub.respondWith(async (body) => {
    await gate;
    return defaultReply(body);
  });
  const id = await queueOne(s);
  const before = await app.get(s, `/dashboard/jobs/${id}`);
  assert.equal(before.res.status, 200);
  assert.match(before.html, /http-equiv="refresh"/);
  assert.match(before.html, /Processing… This page refreshes every 3 seconds\./);

  release();
  await app.context.queueService.idle();
  const after = await app.get(s, `/dashboard/jobs/${id}`);
  assert.equal(after.res.status, 200);
  assert.doesNotMatch(after.html, /http-equiv="refresh"/);
  assert.match(after.html, /Pale yellow/);
  assert.ok(decodeEntities(after.html).includes(FIXED_DISCLAIMER));
  assert.equal(app.context.credits.balance(s.user.id), 1);
});

test('job page and history detail show the reference color chart with the result selected', async () => {
  const s = await app.signedIn({ credits: 2 });
  const urineJob = await queueOne(s);
  await app.context.queueService.idle();
  const job = await app.get(s, `/dashboard/jobs/${urineJob}`);
  assertChart(job.html, { sampleType: 'urine', tiles: 10, selected: 'Pale yellow' });
  const urineId = app.context.jobs.byId(urineJob).analysis_id;
  const urineHtml = (await app.get(s, `/dashboard/history/${urineId}`)).html;
  assertChart(urineHtml, { sampleType: 'urine', tiles: 10, selected: 'Pale yellow' });
  assert.doesNotMatch(
    urineHtml,
    /Explanations code:|Shared code:|Sample code:/,
    'no model or version refs on the result page',
  );

  app.stub.respondWith(() =>
    JSON.stringify(validResult('stool', { classification: 'inconclusive', image_quality: 'inconclusive' })),
  );
  const stoolJob = await queueOne(s, { sampleType: 'stool' });
  await app.context.queueService.idle();
  assertChart((await app.get(s, `/dashboard/jobs/${stoolJob}`)).html, {
    sampleType: 'stool',
    tiles: 9,
    selected: null,
  });
  const stoolId = app.context.jobs.byId(stoolJob).analysis_id;
  assertChart((await app.get(s, `/dashboard/history/${stoolId}`)).html, {
    sampleType: 'stool',
    tiles: 9,
    selected: null,
  });
});

test('failed job shows stored error and refund note; no refresh', async () => {
  const s = await app.signedIn({ credits: 1 });
  app.stub.respondWith(() => ({ status: 500, json: { error: { message: 'boom' } } }));
  const id = await queueOne(s);
  await app.context.queueService.idle();
  const { html } = await app.get(s, `/dashboard/jobs/${id}`);
  assert.doesNotMatch(html, /http-equiv="refresh"/);
  assert.match(html, /Something went wrong while analyzing your photo/);
  assert.match(html, /Your credit was refunded\./);
  assert.equal(app.context.credits.balance(s.user.id), 1);
});

test('admin queues without credits', async () => {
  const s = await app.signedIn({ role: 'admin' });
  const id = await queueOne(s);
  await app.context.queueService.idle();
  const { html } = await app.get(s, `/dashboard/jobs/${id}`);
  assert.match(html, /Pale yellow/);
});

test('user B gets 404 for user A job, history detail and delete', async () => {
  const a = await app.signedIn({ credits: 1 });
  const b = await app.signedIn({ credits: 1 });
  const id = await queueOne(a);
  await app.context.queueService.idle();
  const analysisId = app.context.jobs.byId(id).analysis_id;
  assert.equal((await app.get(b, `/dashboard/jobs/${id}`)).res.status, 404);
  assert.equal((await app.get(b, `/dashboard/history/${analysisId}`)).res.status, 404);
  assert.equal((await app.post(b, `/dashboard/history/${analysisId}/delete`)).res.status, 404);
  assert.ok(app.context.analyses.byId(analysisId));
  assert.equal((await app.get(a, `/dashboard/history/${analysisId}`)).res.status, 200);
});

test('history filters by sample type and pages 25 rows at a time', async () => {
  const s = await app.signedIn({ credits: 1 });
  for (let i = 0; i < 2; i += 1) insertAnalysis(app, s.user.id, { sampleType: 'stool' });
  for (let i = 0; i < 2; i += 1) insertAnalysis(app, s.user.id);
  await queueOne(s, { sampleType: 'urine' });
  await app.context.queueService.idle();

  const stoolPage = await app.get(s, '/dashboard/history?sample_type=stool');
  assert.equal(countAttr(stoolPage.html, 'data-history-row'), 2);
  assert.doesNotMatch(stoolPage.html, /Pale yellow/);
  const all = await app.get(s, '/dashboard/history?sample_type=bogus');
  assert.equal(countAttr(all.html, 'data-history-row'), 5);
  assert.doesNotMatch(all.html, /Older results/);

  for (let i = 0; i < 27; i += 1) insertAnalysis(app, s.user.id);
  const total = app.context.analyses.forUser(s.user.id, { limit: 100 }).length;
  assert.equal(total, 32);
  const first = await app.get(s, '/dashboard/history');
  assert.equal(countAttr(first.html, 'data-history-row'), 25);
  const link = olderHref(first.html);
  assert.match(link ?? '', /^\/dashboard\/history\?[^"]*before_id=\d+/, 'older link');
  const second = await app.get(s, link);
  assert.equal(countAttr(second.html, 'data-history-row'), total - 25);
});

test('delete moves the row to Trash, redirects with notice', async () => {
  const s = await app.signedIn({ credits: 1 });
  const id = await queueOne(s);
  await app.context.queueService.idle();
  const analysisId = app.context.jobs.byId(id).analysis_id;
  const bad = await app.post(s, `/dashboard/history/${analysisId}/delete`, {}, { csrf: 'nope' });
  assert.equal(bad.res.status, 403);
  const { res } = await app.post(s, `/dashboard/history/${analysisId}/delete`);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/dashboard/history?notice=trashed');
  assert.equal(app.context.analyses.byId(analysisId), null);
  assert.ok(app.context.analyses.byIdIncludingTrashed(analysisId).deleted_at);
  const page = await app.get(s, '/dashboard/history?notice=trashed');
  assert.match(page.html, /Moved to Trash\./);
  const job = await app.get(s, `/dashboard/jobs/${id}`);
  assert.equal(job.res.status, 200);
  assert.match(job.html, /This result is in your Trash\./);
});

test('4th queued upload shows the queue-full message with 429', async () => {
  const s = await app.signedIn({ credits: 5 });
  const { promise: gate, resolve: release } = Promise.withResolvers();
  app.stub.respondWith(async () => {
    await gate;
    return { status: 500, json: { error: { message: 'x' } } };
  });
  for (let i = 0; i < 3; i += 1) await queueOne(s);
  const fourth = await app.upload(s, QUEUE_PATH, { file: jpeg });
  assert.equal(fourth.res.status, 429);
  assert.ok(fourth.html.includes(QUEUE_FULL));
  release();
  await app.context.queueService.idle();
});

test('upload errors re-render the form: no credits, bad type, corrupt, missing, bad csrf', async () => {
  const none = await app.signedIn({ credits: 0 });
  const noCredits = await app.upload(none, QUEUE_PATH, { file: jpeg });
  assert.equal(noCredits.res.status, 402);
  assert.ok(noCredits.html.includes(NO_CREDITS_MESSAGE));

  const s = await app.signedIn({ credits: 1 });
  const text = await app.upload(s, QUEUE_PATH, { file: Buffer.from('hello world, not an image') });
  assert.equal(text.res.status, 415);
  assert.match(text.html, /Use a JPEG, PNG or WebP photo\./);
  const corrupt = await app.upload(s, QUEUE_PATH, { file: Buffer.concat([jpeg.subarray(0, 40), Buffer.alloc(30, 7)]) });
  assert.equal(corrupt.res.status, 415);
  const missing = await app.upload(s, QUEUE_PATH);
  assert.equal(missing.res.status, 400);
  assert.match(missing.html, /Choose a photo/);
  const badType = await app.upload(s, QUEUE_PATH, { file: jpeg, sampleType: 'blood' });
  assert.equal(badType.res.status, 400);
  const csrf = await app.upload(s, QUEUE_PATH, { file: jpeg, csrf: 'wrong' });
  assert.equal(csrf.res.status, 403);
  assert.equal(app.context.credits.balance(s.user.id), 1);
  assert.equal(app.context.jobs.activeForUser(s.user.id).length, 0);
});

test('too-large upload gives 413', async () => {
  await withApp({ MAX_UPLOAD_MB: '1' }, async (small) => {
    const s = await small.signedIn({ credits: 1 });
    const big = Buffer.alloc(1.5 * 1024 * 1024, 1);
    const { res } = await small.upload(s, QUEUE_PATH, { file: big, name: 'big.jpg' });
    assert.equal(res.status, 413);
  });
});

test('overview shows balance, recent results and active jobs; admin copy', async () => {
  const s = await app.signedIn({ credits: 2 });
  const { promise: gate, resolve: release } = Promise.withResolvers();
  await queueOne(s);
  await app.context.queueService.idle();
  app.stub.respondWith(async () => {
    await gate;
    return { status: 500, json: { error: { message: 'x' } } };
  });
  const activeId = await queueOne(s);
  const { res, html } = await app.get(s, '/dashboard');
  assert.equal(res.status, 200);
  assert.match(html, /Pale yellow/);
  assert.ok(html.includes(`/dashboard/jobs/${activeId}`));
  assert.match(html, /UTC/);
  assert.match(html, /latest 5 shown below/);
  assert.match(html, /<span class="capitalize">urine<\/span> · (pending|running)/);
  release();
  await app.context.queueService.idle();

  const admin = await app.signedIn({ role: 'admin' });
  const adminPage = await app.get(admin, '/dashboard');
  assert.match(adminPage.html, /Unlimited/);
  assert.doesNotMatch(adminPage.html, /no credits used/);
});

test('dashboard routes require sign-in', async () => {
  const res = await app.request('/dashboard');
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location'), /^\/login/);
});

test('dashboard upload is rate limited and shares the budget with POST /analyze', async () => {
  await withApp({ RATE_LIMIT_ANALYZE_MAX: '3' }, async (limited) => {
    const s = await limited.signedIn({ credits: 10 });
    const { user } = s;
    const send = async (path) => (await limited.upload(s, path, { file: jpeg, name: 'p.jpg' })).res;
    assert.equal((await send(UPLOAD_PATHS.front)).status, 200);
    assert.equal((await send(UPLOAD_PATHS.front)).status, 200);
    assert.equal((await send(QUEUE_PATH)).status, 303);
    await limited.context.queueService.idle();
    const jobsBefore = limited.context.jobs.countActive();
    const balance = limited.context.credits.balance(user.id);
    const refused = await limited.upload(s, QUEUE_PATH, { file: jpeg, name: 'p.jpg' });
    assert.equal(refused.res.status, 429);
    assert.match(refused.html, /Too many requests\. Try again in a few minutes\./);
    assert.equal(limited.context.credits.balance(user.id), balance);
    assert.equal(limited.context.jobs.countActive(), jobsBefore);
    assert.equal(limited.context.analyses.forUser(user.id, {}).length, 3);
  });
});

test('history ignores ?notice= keys that are not its own (prototype names)', async () => {
  const s = await app.signedIn();
  for (const key of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    const { res, html } = await app.get(s, `/dashboard/history?notice=${key}`);
    assert.equal(res.status, 200, key);
    assert.doesNotMatch(html, /notice-ok/, key);
    assert.doesNotMatch(html, /native code/, key);
  }
});

test('job ids must be strict positive integers', async () => {
  const s = await app.signedIn({ credits: 1 });
  const id = await queueOne(s);
  await app.context.queueService.idle();
  assert.equal((await app.get(s, `/dashboard/jobs/${id}`)).res.status, 200);
  for (const bad of [`${id}abc`, `0${id}`, `${id}.0`, '-1', '0']) {
    assert.equal((await app.get(s, `/dashboard/jobs/${bad}`)).res.status, 404, bad);
  }
});

