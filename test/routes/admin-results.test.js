import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { countAttr, escapeHtml, startApp, summaryValue, withApp } from '../helpers/http.js';
import { insertAnalysis } from '../helpers/fixtures.js';
import { assertChart } from '../helpers/chart.js';

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

const adminSession = () => app.signedIn({ role: 'admin' });

test('non-admin gets 404 on results and evaluation', async () => {
  const s = await app.signedIn();
  for (const p of ['/admin/results', '/admin/results/1', '/admin/evaluation']) {
    assert.equal((await app.get(s, p)).res.status, 404, p);
  }
  assert.equal((await app.post(s, '/admin/results/1/review', {})).res.status, 404);
});

test('results list shows every user, filters, and paginates', async () => {
  const admin = await adminSession();
  const ann = await app.createUser({ displayName: 'Ann <b>Lister' });
  const ids = [];
  for (let i = 0; i < 27; i += 1) ids.push(insertAnalysis(app, ann.id, { sample_type: 'urine' }));
  const stoolId = insertAnalysis(app, ann.id, { sampleType: 'stool' });
  let r = await app.get(admin, `/admin/results?user_id=${ann.id}`);
  assert.equal(r.res.status, 200);
  assert.match(r.html, /Ann &lt;b&gt;Lister/);
  assert.doesNotMatch(r.html, /Ann <b>/);
  assert.match(r.html, /Older results/);
  assert.equal(countAttr(r.html, 'data-result-row'), 25);
  r = await app.get(admin, `/admin/results?user_id=${ann.id}&sample_type=stool`);
  assert.equal(countAttr(r.html, 'data-result-row'), 1);
  assert.match(r.html, new RegExp(`/admin/results/${stoolId}`));
  assert.match(r.html, /<td class="capitalize">stool<\/td>/);
  assert.match(r.html, /<td class="capitalize">good<\/td>/);
  r = await app.get(admin, `/admin/results?user_id=${ann.id}&sample_type=bogus&before_id=abc`);
  assert.equal(countAttr(r.html, 'data-result-row'), 25);
  r = await app.get(admin, `/admin/results?user_id=${ann.id}&before_id=${ids[2]}`);
  assert.equal(countAttr(r.html, 'data-result-row'), 2);
  assert.doesNotMatch(r.html, /Older results/);
});

test('detail 404s for unknown id; review saves, then evaluation reflects accuracy', async () => {
  const admin = await adminSession();
  const owner = await app.createUser({ displayName: 'Owen' });
  assert.equal((await app.get(admin, '/admin/results/999999')).res.status, 404);
  assert.equal((await app.get(admin, '/admin/results/abc')).res.status, 404);
  const a = insertAnalysis(app, owner.id, { classification: 'amber', shared_ref: 'admin:v7', sample_ref: 'admin:v3' });
  const b = insertAnalysis(app, owner.id, { classification: 'amber', shared_ref: 'admin:v7', sample_ref: 'admin:v3' });
  let r = await app.get(admin, `/admin/results/${a}`);
  assert.equal(r.res.status, 200);
  assert.match(r.html, /Owen/);
  assert.match(r.html, /name="reference_label"/);
  assert.match(r.html, /— none —/);
  assert.match(r.html, /name="_csrf"/);

  r = await app.post(admin, `/admin/results/${a}/review`, {
    reference_label: 'amber',
    reviewer_correct: 'true',
    reviewer_note: 'ok',
  });
  assert.equal(r.res.status, 303);
  assert.match(r.res.headers.get('location'), new RegExp(`^/admin/results/${a}\\?notice=`));
  const saved = app.context.analyses.byId(a);
  assert.equal(saved.reference_label, 'amber');
  assert.equal(saved.reviewer_correct, true);
  r = await app.get(admin, r.res.headers.get('location'));
  assert.match(r.html, /Review saved/);
  assert.match(r.html, /<option value="amber" selected/);

  await app.post(admin, `/admin/results/${b}/review`, { reference_label: 'yellow', reviewer_correct: '' });
  assert.equal(app.context.analyses.byId(b).reviewer_correct, null);

  r = await app.get(admin, '/admin/evaluation?sample_type=urine');
  assert.equal(r.res.status, 200);
  assert.match(r.html, /50\.0%/);
  assert.match(r.html, /<table[^>]*data-confusion/);
  assert.match(r.html, /—/);
});

test('invalid label -> 400 with submitted values; bad reviewer_correct -> 400', async () => {
  const admin = await adminSession();
  const owner = await app.createUser();
  const id = insertAnalysis(app, owner.id);
  let r = await app.post(admin, `/admin/results/${id}/review`, { reference_label: 'nope', reviewer_note: 'keep me' });
  assert.equal(r.res.status, 400);
  assert.ok(r.html.includes(escapeHtml("isn't valid")), 'the label error');
  assert.match(r.html, /keep me/);
  assert.equal(app.context.analyses.byId(id).reference_label, null);
  r = await app.post(admin, `/admin/results/${id}/review`, { reference_label: '', reviewer_correct: 'maybe' });
  assert.equal(r.res.status, 400);
  r = await app.post(admin, '/admin/results/999999/review', { reference_label: '' });
  assert.equal(r.res.status, 404);
});

test('the review form checks the radio for the stored or submitted reviewer_correct, else Not set', async () => {
  const admin = await adminSession();
  const owner = await app.createUser();
  const id = insertAnalysis(app, owner.id);
  const checked = (html) => [...html.matchAll(/name="reviewer_correct" value="([^"]*)" checked/g)].map((m) => m[1]);
  assert.deepEqual(checked((await app.get(admin, `/admin/results/${id}`)).html), ['']);
  await app.post(admin, `/admin/results/${id}/review`, { reference_label: '', reviewer_correct: 'false' });
  assert.deepEqual(checked((await app.get(admin, `/admin/results/${id}`)).html), ['false']);
  await app.post(admin, `/admin/results/${id}/review`, { reference_label: '', reviewer_correct: 'true' });
  assert.deepEqual(checked((await app.get(admin, `/admin/results/${id}`)).html), ['true']);
  const refused = await app.post(admin, `/admin/results/${id}/review`, {
    reference_label: '',
    reviewer_correct: 'maybe',
  });
  assert.equal(refused.res.status, 400);
  assert.deepEqual(checked(refused.html), ['']);
});

test('pair filter counts only that pair; dropdown lists only present pairs', async () => {
  const admin = await adminSession();
  const owner = await app.createUser();
  const makeStool = (cls, ref) =>
    insertAnalysis(app, owner.id, {
      sampleType: 'stool',
      classification: cls,
      sample_ref: ref,
      shared_ref: 'code:shared_rules_v2',
    });
  const x1 = makeStool('brown', 'code:stool_color_v2');
  const x2 = makeStool('green', 'code:stool_color_v2');
  const y1 = makeStool('brown', 'admin:v9');
  for (const [id, label] of [
    [x1, 'brown'],
    [x2, 'brown'],
    [y1, 'brown'],
  ]) {
    app.context.analyses.review(id, { reference_label: label });
  }
  let r = await app.get(admin, '/admin/evaluation?sample_type=stool');
  assert.match(r.html, /All prompt versions/);
  assert.match(r.html, /code:shared_rules_v2 \+ code:stool_color_v2/);
  assert.match(r.html, /code:shared_rules_v2 \+ admin:v9/);
  assert.doesNotMatch(r.html, /admin:v77/);
  assert.equal(summaryValue(r.html, 'Labeled'), '3');
  const pair = encodeURIComponent('code:shared_rules_v2|admin:v9');
  r = await app.get(admin, `/admin/evaluation?sample_type=stool&pair=${pair}`);
  assert.equal(summaryValue(r.html, 'Labeled'), '1');
  assert.match(r.html, /100\.0%/);
  r = await app.get(admin, '/admin/evaluation?sample_type=stool&pair=bogus%7Cpair');
  assert.equal(r.res.status, 200);
  assert.equal(summaryValue(r.html, 'Labeled'), '3');
  r = await app.get(admin, '/admin/evaluation?sample_type=zzz');
  assert.equal(r.res.status, 200);
});

test('evaluation with no labels shows the starter note', async () => {
  await withApp({}, async (fresh) => {
    const s = await fresh.signedIn({ role: 'admin' });
    const { res, html } = await fresh.get(s, '/admin/evaluation?sample_type=urine');
    assert.equal(res.status, 200);
    assert.match(html, /No human reference labels are available/);
  });
});

test('result detail shows the reference color chart; nothing selected when no sample was detected', async () => {
  const admin = await adminSession();
  const owner = await app.createUser();
  const amber = insertAnalysis(app, owner.id, { classification: 'amber' });
  assertChart((await app.get(admin, `/admin/results/${amber}`)).html, {
    sampleType: 'urine',
    tiles: 10,
    selected: 'Amber',
  });
  const stool = insertAnalysis(app, owner.id, { sampleType: 'stool', classification: 'red_or_reddish' });
  assertChart((await app.get(admin, `/admin/results/${stool}`)).html, {
    sampleType: 'stool',
    tiles: 9,
    selected: 'Red or reddish',
  });
  const missing = insertAnalysis(app, owner.id, {
    classification: 'inconclusive',
    sample_detected: false,
    image_quality: 'inconclusive',
    confidence: 'low',
  });
  assertChart((await app.get(admin, `/admin/results/${missing}`)).html, {
    sampleType: 'urine',
    tiles: 10,
    selected: null,
  });
  const other = insertAnalysis(app, owner.id, { classification: 'other' });
  assertChart((await app.get(admin, `/admin/results/${other}`)).html, {
    sampleType: 'urine',
    tiles: 10,
    selected: null,
  });
});

test('result detail does not show the model or prompt version refs', async () => {
  const admin = await adminSession();
  const owner = await app.createUser();
  const id = insertAnalysis(app, owner.id, { classification: 'amber' });
  const html = (await app.get(admin, `/admin/results/${id}`)).html;
  assert.doesNotMatch(html, /Explanations code:|Shared code:|Model gpt-6-luna/);
});

test("admin Delete moves any result to its owner's Trash; the owner can restore it", async (t) => {
  const trashAsAdmin = t.mock.method(app.context.resultsService, 'trashAsAdmin');
  const admin = await adminSession();
  const owner = await app.createUser();
  const id = insertAnalysis(app, owner.id, { classification: 'amber' });

  const list = await app.get(admin, '/admin/results');
  assert.match(list.html, new RegExp(`action="/admin/results/${id}/delete"`));
  assert.match(list.html, /title="Move to Trash"[^>]*>[\s\S]*?Delete\s*<\/button>/);

  const { res } = await app.post(admin, `/admin/results/${id}/delete`);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/results?notice=trashed');
  assert.match((await app.get(admin, '/admin/results?notice=trashed')).html, /Moved to Trash\./);
  assert.equal((await app.get(admin, `/admin/results/${id}`)).res.status, 404);
  assert.equal(app.context.analyses.countTrashed(owner.id), 1);
  assert.equal(trashAsAdmin.mock.callCount(), 1, 'the admin move, not the owner-scoped one');
  assert.deepEqual(trashAsAdmin.mock.calls[0].arguments, [id]);

  assert.equal((await app.post(admin, `/admin/results/${id}/delete`)).res.status, 404);
  assert.equal((await app.post(admin, '/admin/results/999999/delete')).res.status, 404);
  assert.equal((await app.post(admin, '/admin/results/abc/delete')).res.status, 404);

  assert.equal(app.context.analyses.restoreOwned(id, owner.id), true);
  assert.equal((await app.get(admin, `/admin/results/${id}`)).res.status, 200);
});

test('admin result delete needs CSRF and an admin', async () => {
  const admin = await adminSession();
  const owner = await app.createUser();
  const id = insertAnalysis(app, owner.id);
  const noCsrf = await app.request(`/admin/results/${id}/delete`, { cookie: admin.cookie, method: 'POST' });
  assert.equal(noCsrf.status, 403);
  const user = await app.login(owner.email);
  assert.equal((await app.post(user, `/admin/results/${id}/delete`)).res.status, 404);
  assert.equal(app.context.analyses.countTrashed(owner.id), 0);
});
