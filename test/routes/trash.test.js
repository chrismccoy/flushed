import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { countAttr, navCount, olderHref, startApp, summaryValue, withApp } from '../helpers/http.js';
import { insertAnalysis } from '../helpers/fixtures.js';

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

const trashRows = (html) => countAttr(html, 'data-trash-row');

const badge = (html) => navCount(html, 'trash');

const re = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('signed out, the Trash redirects to sign-in', async () => {
  const res = await app.request('/dashboard/trash');
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location'), /^\/login/);
});

test('History delete moves the result to Trash and says so with a link to Trash', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  const keep = insertAnalysis(app, s.user.id, { sampleType: 'stool' });

  const list = await app.get(s, '/dashboard/history');
  assert.match(list.html, /title="Move to Trash"[^>]*>[\s\S]*?Delete\s*<\/button>/);
  assert.match(list.html, new RegExp(`action="/dashboard/history/${id}/delete"`));

  const { res } = await app.post(s, `/dashboard/history/${id}/delete`);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/dashboard/history?notice=trashed');
  assert.equal(app.context.analyses.byId(id), null);
  assert.ok(app.context.analyses.byIdIncludingTrashed(id).deleted_at, 'kept in Trash, not deleted');

  const page = await app.get(s, '/dashboard/history?notice=trashed');
  const notice = /<div\b[^>]*\brole="status"[\s\S]*?<\/div>/.exec(page.html)?.[0] ?? '';
  assert.match(notice, /Moved to Trash\./);
  assert.match(notice, /href="\/dashboard\/trash"/);
  assert.doesNotMatch(page.html, new RegExp(`href="/dashboard/history/${id}"`));
  assert.match(page.html, new RegExp(`href="/dashboard/history/${keep}"`));
  assert.equal((await app.get(s, `/dashboard/history/${id}`)).res.status, 404, 'detail of a trashed result is 404');
  assert.equal((await app.post(s, `/dashboard/history/${id}/delete`)).res.status, 404, 'trashing twice is 404');
  assert.equal(
    (await app.get(s, '/dashboard/history?notice=deleted')).html.includes('notice-ok'),
    false,
    'old notice key is gone',
  );
});

test('the result page offers "Move to Trash" with its own confirm label', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  const { html } = await app.get(s, `/dashboard/history/${id}`);
  assert.match(html, /Move to Trash/);
  assert.match(html, /Move this result to Trash\?/);
  assert.doesNotMatch(html, /Delete this result/);
  assert.match(html, new RegExp(`action="/dashboard/history/${id}/delete"`));
});

test('another user cannot trash, restore, purge or see a result in Trash', async () => {
  const a = await app.signedIn();
  const b = await app.signedIn();
  const live = insertAnalysis(app, a.user.id);
  const trashed = insertAnalysis(app, a.user.id);
  app.context.analyses.trashOwned(trashed, a.user.id);

  assert.equal((await app.post(b, `/dashboard/history/${live}/delete`)).res.status, 404);
  assert.equal(app.context.analyses.byId(live).deleted_at, null);
  assert.equal((await app.post(b, `/dashboard/trash/${trashed}/restore`)).res.status, 404);
  assert.equal((await app.post(b, `/dashboard/trash/${trashed}/purge`)).res.status, 404);
  assert.ok(app.context.analyses.byIdIncludingTrashed(trashed).deleted_at, "still in A's Trash");
  const bTrash = await app.get(b, '/dashboard/trash');
  assert.equal(trashRows(bTrash.html), 0);
  assert.doesNotMatch(bTrash.html, new RegExp(`/dashboard/trash/${trashed}/`));
  assert.equal((await app.post(b, '/dashboard/trash/empty')).res.status, 303);
  assert.ok(app.context.analyses.byIdIncludingTrashed(trashed));
});

test('the Trash page lists own trashed results with dates, actions and confirm labels', async () => {
  const s = await app.signedIn();
  const urine = insertAnalysis(app, s.user.id, { classification: 'dark_yellow' });
  const stool = insertAnalysis(app, s.user.id, { sampleType: 'stool', classification: 'dark_brown' });
  insertAnalysis(app, s.user.id); 
  app.context.analyses.trashOwned(urine, s.user.id, new Date('2026-10-20T08:30:00.000Z'));
  app.context.analyses.trashOwned(stool, s.user.id, new Date('2026-10-25T09:15:00.000Z'));
  const created = app.context.analyses.byIdIncludingTrashed(urine).created_at;

  const { res, html } = await app.get(s, '/dashboard/trash');
  assert.equal(res.status, 200);
  assert.match(html, /<title>[^<]*Trash/);
  assert.equal(trashRows(html), 2);
  assert.ok(html.indexOf(`/dashboard/trash/${stool}/restore`) < html.indexOf(`/dashboard/trash/${urine}/restore`));

  const row = /<tr data-trash-row[\s\S]*?<\/tr>/g;
  const rows = html.match(row);
  const urineRow = rows.find((r) => r.includes(`/dashboard/trash/${urine}/`));
  const stoolRow = rows.find((r) => r.includes(`/dashboard/trash/${stool}/`));
  assert.match(urineRow, />\s*urine\s*</i);
  assert.match(urineRow, /<span\b[^>]*\bdata-swatch\b/);
  assert.match(urineRow, /Dark yellow/);
  assert.match(urineRow, new RegExp(re(`${created.slice(0, 16).replace('T', ' ')} UTC`)), 'analysed date');
  assert.match(urineRow, /2026-10-20 08:30 UTC/, 'trashed date');
  assert.match(urineRow, /Deleted forever on 2026-11-19/, 'trashed + 30 days');
  assert.match(stoolRow, /Dark brown/);
  assert.match(stoolRow, /Deleted forever on 2026-11-24/);
  for (const r of [urineRow, stoolRow]) {
    assert.match(r, /Restore/);
    assert.match(r, /Delete forever/);
    assert.match(r, /Delete forever\?/);
    assert.match(r, /data-confirm-open/);
  }
  assert.match(html, /action="\/dashboard\/trash\/empty"/);
  assert.match(html, /Empty trash/);
  assert.match(html, /Empty trash\? This can(&#39;|')t be undone\./);
  assert.match(html, /\/js\/inline-confirm\.js/);
});

test('an empty Trash shows the empty state and no Empty trash button', async () => {
  const s = await app.signedIn();
  const { html } = await app.get(s, '/dashboard/trash');
  assert.equal(trashRows(html), 0);
  assert.match(html, /\bdata-empty-state\b/);
  assert.match(html, /Trash is empty/);
  assert.doesNotMatch(html, /action="\/dashboard\/trash\/empty"/);
});

test('"Deleted forever on" follows TRASH_RETENTION_DAYS', async () => {
  await withApp({ TRASH_RETENTION_DAYS: '7' }, async (other) => {
    const s = await other.signedIn();
    const id = insertAnalysis(other, s.user.id);
    other.context.analyses.trashOwned(id, s.user.id, new Date('2026-12-30T23:00:00.000Z'));
    const { html } = await other.get(s, '/dashboard/trash');
    assert.match(html, /Deleted forever on 2027-01-06/);
  });
});

test('the Trash pages 25 at a time with an Older link', async () => {
  const s = await app.signedIn();
  const base = Date.parse('2026-10-01T00:00:00.000Z');
  for (let i = 0; i < 27; i += 1) {
    const id = insertAnalysis(app, s.user.id);
    app.context.analyses.trashOwned(id, s.user.id, new Date(base + i * 60_000));
  }
  const first = await app.get(s, '/dashboard/trash');
  assert.equal(trashRows(first.html), 25);
  const link = olderHref(first.html);
  assert.match(link ?? '', /^\/dashboard\/trash\?before_id=\d+$/, 'older link');
  const second = await app.get(s, link);
  assert.equal(trashRows(second.html), 2);
  assert.doesNotMatch(second.html, /before_id=/);
  const ids = (html) => [...html.matchAll(/\/dashboard\/trash\/(\d+)\/restore/g)].map((m) => m[1]);
  const all = [...ids(first.html), ...ids(second.html)];
  assert.equal(new Set(all).size, 27);
  assert.equal((await app.get(s, '/dashboard/trash?before_id=abc')).res.status, 200);
});

test('Restore puts the result back in History with its review label', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  app.context.analyses.review(id, { reference_label: 'dark_yellow', reviewer_correct: false, reviewer_note: 'n' });
  await app.post(s, `/dashboard/history/${id}/delete`);

  const { res } = await app.post(s, `/dashboard/trash/${id}/restore`);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/dashboard/trash?notice=restored');
  const row = app.context.analyses.byId(id);
  assert.equal(row.deleted_at, null);
  assert.equal(row.reference_label, 'dark_yellow');
  assert.equal(row.reviewer_correct, false);
  const page = await app.get(s, '/dashboard/trash?notice=restored');
  assert.match(page.html, /Result restored\./);
  assert.equal(trashRows(page.html), 0);
  assert.match((await app.get(s, '/dashboard/history')).html, new RegExp(`href="/dashboard/history/${id}"`));
  assert.equal((await app.get(s, `/dashboard/history/${id}`)).res.status, 200);
});

test('Restore and Delete forever answer 404 for a live, missing or malformed id', async () => {
  const s = await app.signedIn();
  const live = insertAnalysis(app, s.user.id);
  for (const action of ['restore', 'purge']) {
    for (const id of [String(live), '999999', 'abc', '012', '0', '-1']) {
      assert.equal((await app.post(s, `/dashboard/trash/${id}/${action}`)).res.status, 404, `${action} ${id}`);
    }
  }
  assert.ok(app.context.analyses.byId(live), 'a live result is never purged');
});

test('Delete forever removes one trashed result for good', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  const other = insertAnalysis(app, s.user.id);
  app.context.analyses.trashOwned(id, s.user.id);
  app.context.analyses.trashOwned(other, s.user.id);

  const { res } = await app.post(s, `/dashboard/trash/${id}/purge`);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/dashboard/trash?notice=purged');
  assert.equal(app.context.analyses.byIdIncludingTrashed(id), null);
  assert.ok(app.context.analyses.byIdIncludingTrashed(other));
  const page = await app.get(s, '/dashboard/trash?notice=purged');
  assert.match(page.html, /Result deleted forever\./);
  assert.equal(trashRows(page.html), 1);
  assert.equal((await app.post(s, `/dashboard/trash/${id}/purge`)).res.status, 404, 'already gone');
});

test("Empty trash removes all of the owner's trashed results and nothing else", async () => {
  const s = await app.signedIn();
  const other = await app.signedIn();
  const live = insertAnalysis(app, s.user.id);
  const t1 = insertAnalysis(app, s.user.id);
  const t2 = insertAnalysis(app, s.user.id, { sampleType: 'stool' });
  const othersTrashed = insertAnalysis(app, other.user.id);
  app.context.analyses.trashOwned(t1, s.user.id);
  app.context.analyses.trashOwned(t2, s.user.id);
  app.context.analyses.trashOwned(othersTrashed, other.user.id);

  const { res } = await app.post(s, '/dashboard/trash/empty');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/dashboard/trash?notice=emptied');
  assert.equal(app.context.analyses.byIdIncludingTrashed(t1), null);
  assert.equal(app.context.analyses.byIdIncludingTrashed(t2), null);
  assert.ok(app.context.analyses.byId(live));
  assert.ok(app.context.analyses.byIdIncludingTrashed(othersTrashed));
  const page = await app.get(s, '/dashboard/trash?notice=emptied');
  assert.match(page.html, /Trash emptied\./);
  assert.equal(trashRows(page.html), 0);
});

test('every Trash POST and the History delete refuse a bad CSRF token and change nothing', async () => {
  const s = await app.signedIn();
  const live = insertAnalysis(app, s.user.id);
  const trashed = insertAnalysis(app, s.user.id);
  app.context.analyses.trashOwned(trashed, s.user.id);
  for (const path of [
    `/dashboard/history/${live}/delete`,
    `/dashboard/trash/${trashed}/restore`,
    `/dashboard/trash/${trashed}/purge`,
    '/dashboard/trash/empty',
  ]) {
    assert.equal((await app.post(s, path, {}, { csrf: 'nope' })).res.status, 403, path);
    assert.equal(
      (await app.request(path, { cookie: s.cookie, method: 'POST' })).status,
      403,
      `${path} without a token`,
    );
  }
  assert.equal(app.context.analyses.byId(live).deleted_at, null);
  assert.ok(app.context.analyses.byIdIncludingTrashed(trashed).deleted_at);
});

test('the Trash ignores ?notice= keys that are not its own', async () => {
  const s = await app.signedIn();
  for (const key of ['__proto__', 'constructor', 'toString', 'trashed', 'nope']) {
    const { res, html } = await app.get(s, `/dashboard/trash?notice=${key}`);
    assert.equal(res.status, 200, key);
    assert.doesNotMatch(html, /notice-ok/, key);
  }
});

test('the sidebar shows Trash under History with a count badge only when the Trash is not empty', async () => {
  const s = await app.signedIn();
  let page = await app.get(s, '/dashboard');
  const historyAt = page.html.indexOf('href="/dashboard/history"');
  const trashAt = page.html.indexOf('href="/dashboard/trash"');
  const accountAt = page.html.indexOf('href="/account"', historyAt);
  assert.ok(historyAt > 0 && trashAt > historyAt && trashAt < accountAt, 'Trash sits between History and Account');
  assert.equal(badge(page.html), null);

  const a = insertAnalysis(app, s.user.id);
  const b = insertAnalysis(app, s.user.id);
  insertAnalysis(app, s.user.id);
  app.context.analyses.trashOwned(a, s.user.id);
  page = await app.get(s, '/dashboard');
  assert.equal(badge(page.html), '1');
  app.context.analyses.trashOwned(b, s.user.id);
  page = await app.get(s, '/account');
  assert.equal(badge(page.html), '2');
  const trashPage = await app.get(s, '/dashboard/trash');
  assert.match(trashPage.html, /href="\/dashboard\/trash" aria-current="page"/);
  assert.equal(badge(trashPage.html), '2');

  const other = await app.signedIn();
  assert.equal(badge((await app.get(other, '/dashboard')).html), null);

  await app.post(s, '/dashboard/trash/empty');
  assert.equal(badge((await app.get(s, '/dashboard')).html), null);
});

test('the job page says a trashed result is in Trash, and gone once deleted forever', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  const jobId = app.context.jobs.insert({ userId: s.user.id, sampleType: 'urine' });
  app.context.jobs.setRunning(jobId);
  app.context.jobs.setDone(jobId, id);
  let page = await app.get(s, `/dashboard/jobs/${jobId}`);
  assert.match(page.html, /data-field="label"/);
  assert.doesNotMatch(page.html, /in your Trash/);

  await app.post(s, `/dashboard/history/${id}/delete`);
  page = await app.get(s, `/dashboard/jobs/${jobId}`);
  assert.equal(page.res.status, 200);
  assert.match(page.html, /This result is in your Trash\./);
  assert.match(page.html, /href="\/dashboard\/trash"/);
  assert.doesNotMatch(page.html, /data-field="label"/);
  assert.doesNotMatch(page.html, /Open in history/);

  await app.post(s, `/dashboard/trash/${id}/purge`);
  page = await app.get(s, `/dashboard/jobs/${jobId}`);
  assert.match(page.html, /This result is no longer available\./);
  assert.doesNotMatch(page.html, /in your Trash/);

  const other = await app.signedIn();
  assert.equal((await app.get(other, `/dashboard/jobs/${jobId}`)).res.status, 404);
});

test('the dashboard leaves trashed results out of the latest results', async () => {
  const s = await app.signedIn();
  const keep = insertAnalysis(app, s.user.id);
  const gone = insertAnalysis(app, s.user.id);
  app.context.analyses.trashOwned(gone, s.user.id);
  const { html } = await app.get(s, '/dashboard');
  assert.match(html, new RegExp(`href="/dashboard/history/${keep}"`));
  assert.doesNotMatch(html, new RegExp(`href="/dashboard/history/${gone}"`));
});

test('admins never see trashed results: results list and detail, overview counts, evaluation and its prompt filter', async () => {
  await withApp({}, async (iso) => {
    const admin = await iso.signedIn({ role: 'admin' });
    const user = await iso.signedIn();
    const live = insertAnalysis(iso, user.user.id);
    const gone = insertAnalysis(iso, user.user.id, { shared_ref: 'admin:v9' });
    const goneStool = insertAnalysis(iso, user.user.id, { sampleType: 'stool' });
    iso.context.analyses.review(gone, { reference_label: 'pale_yellow', reviewer_correct: true });
    await iso.post(user, `/dashboard/history/${gone}/delete`);
    await iso.post(user, `/dashboard/history/${goneStool}/delete`);

    const list = await iso.get(admin, '/admin/results');
    assert.equal(countAttr(list.html, 'data-result-row'), 1);
    assert.match(list.html, new RegExp(`href="/admin/results/${live}"`));
    assert.equal(countAttr((await iso.get(admin, '/admin/results?sample_type=stool')).html, 'data-result-row'), 0);
    assert.equal((await iso.get(admin, `/admin/results/${gone}`)).res.status, 404);
    const review = await iso.post(admin, `/admin/results/${gone}/review`, { reference_label: 'pale_yellow' });
    assert.equal(review.res.status, 404, 'a trashed result cannot be reviewed');

    const overview = (await iso.get(admin, '/admin')).html;
    const widget = /data-widget="analyses"[\s\S]*?<\/section>/.exec(overview)[0];
    assert.match(widget, /urine<\/td><td>1<\/td>/);
    assert.doesNotMatch(widget, /stool/);

    const evaluation = (await iso.get(admin, '/admin/evaluation?sample_type=urine')).html;
    assert.equal(summaryValue(evaluation, 'Total predictions'), '1');
    assert.doesNotMatch(evaluation, /admin:v9/);
    const filtered = (
      await iso.get(
        admin,
        `/admin/evaluation?sample_type=urine&pair=${encodeURIComponent('admin:v9|code:urine_color_v2')}`,
      )
    ).html;
    assert.equal(summaryValue(filtered, 'Total predictions'), '1', 'an unknown pair falls back to all live rows');
    assert.equal(
      summaryValue((await iso.get(admin, '/admin/evaluation?sample_type=stool')).html, 'Total predictions'),
      '0',
    );

    await iso.post(user, `/dashboard/trash/${gone}/restore`);
    assert.equal(countAttr((await iso.get(admin, '/admin/results')).html, 'data-result-row'), 2);
    assert.match((await iso.get(admin, `/admin/results/${gone}`)).html, /pale_yellow|Pale yellow/);
    assert.match((await iso.get(admin, '/admin')).html, /urine<\/td><td>2<\/td>/);
    const back = (
      await iso.get(
        admin,
        `/admin/evaluation?sample_type=urine&pair=${encodeURIComponent('admin:v9|code:urine_color_v2')}`,
      )
    ).html;
    assert.match(back, /admin:v9/);
    assert.equal(summaryValue(back, 'Total predictions'), '1');
    assert.equal(iso.context.analyses.byId(gone).reference_label, 'pale_yellow');

    assert.equal(badge((await iso.get(admin, '/admin')).html), null);
  });
});
