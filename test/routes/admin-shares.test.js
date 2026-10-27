import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { navCount, startApp } from '../helpers/http.js';
import { insertAnalysis } from '../helpers/fixtures.js';
import { SETTING_KEYS } from '../../domain/settings.js';

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

async function sharedResult(options = {}) {
  const user = await app.createUser(options);
  const analysisId = insertAnalysis(app, user.id);
  const { token } = app.context.sharesService.share(user.id, analysisId);
  const shareId = app.context.shares.liveForAnalysis(analysisId).id;
  return { user, analysisId, token, shareId };
}

const badge = (html) => navCount(html, 'shares');

test('non-admin gets 404 on list, detail and revoke of a real link, which stays live', async () => {
  const { token, shareId } = await sharedResult();
  const liveBefore = app.context.sharesService.countLive();
  const s = await app.signedIn();
  assert.equal((await app.get(s, '/admin/shares')).res.status, 404);
  assert.equal((await app.get(s, `/admin/shares/${shareId}`)).res.status, 404);
  assert.equal((await app.post(s, `/admin/shares/${shareId}/revoke`, {})).res.status, 404);
  assert.equal(app.context.shares.byId(shareId).revoked_at, null, 'not revoked');
  assert.ok(app.context.sharesService.open(token, { userAgent: CHROME }), 'link still opens');
  assert.equal(app.context.sharesService.countLive(), liveBefore);
});

test('list shows live and paused links with exact statuses, notes and View link', async (t) => {
  const admin = await app.signedIn({ role: 'admin' });
  const live = await sharedResult({ displayName: 'Livia Live' });
  const trashed = await sharedResult({ displayName: 'Trent Trash' });
  const disabled = await sharedResult({ displayName: 'Dana Disabled' });
  app.context.analyses.trashOwned(trashed.analysisId, trashed.user.id);
  app.context.users.setDisabled(disabled.user.id, true);

  const { res, html } = await app.get(admin, '/admin/shares');
  assert.equal(res.status, 200);
  const rowOf = (name) => html.split('<tr').find((r) => r.includes(name)) ?? '';
  assert.match(rowOf('Livia Live'), />\s*Live\s*</);
  assert.match(rowOf('Trent Trash'), /Paused: in Trash/);
  assert.match(rowOf('Dana Disabled'), /Paused: owner disabled/);
  assert.ok(html.includes('Click counts are approximate: link previews and known bots are skipped.'));
  assert.match(
    rowOf('Livia Live'),
    new RegExp(`href="[^"]*/s/${live.token}"[^>]*target="_blank"[^>]*rel="noopener noreferrer"`),
  );
  assert.ok(rowOf('Livia Live').includes(`/admin/shares/${live.shareId}"`), 'Details link');
  assert.ok(rowOf('Livia Live').includes(`/admin/shares/${live.shareId}/revoke`), 'revoke form');
  assert.ok(!html.includes('Public share links are turned off'), 'no banner while on');

  app.context.settings.set(SETTING_KEYS.publicSharing, false, null);
  t.after(() => app.context.settings.set(SETTING_KEYS.publicSharing, true, null));
  const off = await app.get(admin, '/admin/shares');
  assert.ok(
    off.html.includes(
      "Public share links are turned off in Settings. These links don't work until it's turned back on.",
    ),
  );
});

test('detail shows the owner, lists a recorded IP and 404s for an unknown or revoked id', async () => {
  const admin = await app.signedIn({ role: 'admin' });
  const { user, token, shareId } = await sharedResult({ displayName: 'Desmond Detail' });
  app.context.sharesService.open(token, { ip: '203.0.113.77', userAgent: CHROME });
  const { res, html } = await app.get(admin, `/admin/shares/${shareId}`);
  assert.equal(res.status, 200);
  assert.ok(html.includes('Desmond Detail'), 'owner name');
  assert.ok(html.includes(user.email), 'owner email');
  assert.ok(html.includes('203.0.113.0'), 'the IP is shown truncated to /24');
  assert.ok(!html.includes('203.0.113.77'), 'the full IP is not stored');
  assert.ok(html.includes('Chrome/130.0'));
  assert.equal((await app.get(admin, '/admin/shares/999999')).res.status, 404);
  assert.equal((await app.get(admin, '/admin/shares/abc')).res.status, 404);

  const revoked = await sharedResult();
  app.context.sharesService.revoke(revoked.shareId, admin.user.id);
  assert.equal((await app.get(admin, `/admin/shares/${revoked.shareId}`)).res.status, 404, 'revoked');
});

test('revoke without a CSRF token answers 403 and the link stays live', async () => {
  const admin = await app.signedIn({ role: 'admin' });
  const { token, shareId } = await sharedResult();
  const { res } = await app.post(admin, `/admin/shares/${shareId}/revoke`, {}, { csrf: '' });
  assert.equal(res.status, 403);
  assert.equal(app.context.shares.byId(shareId).revoked_at, null, 'not revoked');
  assert.ok(app.context.sharesService.open(token, { userAgent: CHROME }), 'link still opens');
});

test('revoke redirects with a notice; a second revoke is 404', async () => {
  const admin = await app.signedIn({ role: 'admin' });
  const { token, shareId } = await sharedResult();
  const first = await app.post(admin, `/admin/shares/${shareId}/revoke`, {});
  assert.equal(first.res.status, 303);
  assert.equal(first.res.headers.get('location'), '/admin/shares?notice=revoked');
  assert.equal(app.context.sharesService.open(token, { userAgent: CHROME }), null);
  const page = await app.get(admin, '/admin/shares?notice=revoked');
  assert.ok(page.html.includes('Share link revoked.'));
  assert.equal((await app.post(admin, `/admin/shares/${shareId}/revoke`, {})).res.status, 404);
});

test('sidebar badge shows the live count to admins and never to users', async () => {
  const admin = await app.signedIn({ role: 'admin' });
  const user = await app.signedIn();
  const before = app.context.sharesService.countLive();
  await sharedResult();
  const { html } = await app.get(admin, '/admin/shares');
  assert.equal(badge(html), String(before + 1));
  assert.equal(badge((await app.get(user, '/dashboard')).html), null);
});
