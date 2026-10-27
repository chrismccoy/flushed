import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { countAttr, decodeEntities, startApp } from '../helpers/http.js';
import { insertAnalysis } from '../helpers/fixtures.js';
import { SETTING_KEYS } from '../../domain/settings.js';

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

const STRIP_COPY = "Anyone with this link can see this result. It doesn't expire.";
const UNRESHOWABLE_COPY = "This link can't be shown again. Revoke it and share again to get a new one.";

const setSharing = (on) => app.context.settings.set(SETTING_KEYS.publicSharing, on, null);

function shareUrls(html) {
  const found = html.match(/https?:\/\/[^"'\s<]+\/s\/[A-Za-z0-9_-]{32}/g) ?? [];
  return [...new Set(found)];
}

const hasShareButton = (html, id) => html.includes(`action="/dashboard/history/${id}/share"`);

const hasRevoke = (html, id) => html.includes(`action="/dashboard/history/${id}/unshare"`);

test('share creates a link, the page shows it with Copy and Revoke, and sharing again keeps it', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);

  const before = await app.get(s, `/dashboard/history/${id}`);
  assert.ok(hasShareButton(before.html, id), 'Share button before sharing');
  assert.equal(shareUrls(before.html).length, 0);
  assert.ok(!decodeEntities(before.html).includes(STRIP_COPY));

  const { res } = await app.post(s, `/dashboard/history/${id}/share`);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/dashboard/history/${id}?notice=shared`);

  const page = await app.get(s, `/dashboard/history/${id}?notice=shared`);
  assert.match(page.html, /role="status"[\s\S]*?Share link created\./);
  const urls = shareUrls(page.html);
  assert.equal(urls.length, 1);
  const { host, port } = app.context.config;
  assert.ok(urls[0].startsWith(`http://${host}:${port}/s/`), urls[0]);
  assert.ok(decodeEntities(page.html).includes(STRIP_COPY), 'exact strip copy');
  assert.ok(page.html.includes(`data-copy-link="${urls[0]}"`), 'Copy button carries the URL');
  assert.ok(hasRevoke(page.html, id), 'Revoke confirm');
  assert.ok(!hasShareButton(page.html, id), 'no Share button once shared');
  assert.ok(page.html.includes('data-shared-pill'), 'Shared pill on the result page');
  assert.ok(page.html.includes('/js/copy-link.js'));

  const token = urls[0].split('/s/')[1];
  const visit = await app.request(`/s/${token}`);
  assert.equal(visit.status, 200, 'the shown link works');

  const again = await app.post(s, `/dashboard/history/${id}/share`);
  assert.equal(again.res.status, 303);
  assert.deepEqual(shareUrls((await app.get(s, `/dashboard/history/${id}`)).html), urls, 'same URL');
});

test('revoke removes the link and says so', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  await app.post(s, `/dashboard/history/${id}/share`);
  const token = shareUrls((await app.get(s, `/dashboard/history/${id}`)).html)[0].split('/s/')[1];

  const { res } = await app.post(s, `/dashboard/history/${id}/unshare`);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/dashboard/history/${id}?notice=unshared`);
  const page = await app.get(s, `/dashboard/history/${id}?notice=unshared`);
  assert.match(page.html, /role="status"[\s\S]*?Share link revoked\./);
  assert.equal(shareUrls(page.html).length, 0);
  assert.ok(!hasRevoke(page.html, id));
  assert.ok(hasShareButton(page.html, id));
  assert.equal((await app.request(`/s/${token}`)).status, 404);
  const again = await app.post(s, `/dashboard/history/${id}/unshare`);
  assert.equal(again.res.status, 303, 'nothing left to revoke counts as done');
  assert.equal(again.res.headers.get('location'), `/dashboard/history/${id}?notice=already_unshared`);
});

test("cannot share or unshare another user's result", async () => {
  const a = await app.signedIn();
  const b = await app.signedIn();
  const id = insertAnalysis(app, a.user.id);

  assert.equal((await app.post(b, `/dashboard/history/${id}/share`)).res.status, 404);
  assert.equal(app.context.shares.liveForAnalysis(id), null, 'nothing created');

  app.context.sharesService.share(a.user.id, id);
  assert.equal((await app.post(b, `/dashboard/history/${id}/unshare`)).res.status, 404);
  assert.ok(app.context.shares.liveForAnalysis(id), 'nothing revoked');
  assert.equal((await app.post(b, '/dashboard/history/999999/share')).res.status, 404);
  assert.equal((await app.post(b, '/dashboard/history/abc/unshare')).res.status, 404);
});

test('a trashed result cannot be shared', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  app.context.analyses.trashOwned(id, s.user.id);
  assert.equal((await app.post(s, `/dashboard/history/${id}/share`)).res.status, 404);
  assert.equal(app.context.shares.liveForAnalysis(id), null);
});

test('switch off: no Share button, an existing strip keeps Copy and Revoke, share answers 403', async (t) => {
  t.after(() => setSharing(true));
  const s = await app.signedIn();
  const shared = insertAnalysis(app, s.user.id);
  const plain = insertAnalysis(app, s.user.id);
  await app.post(s, `/dashboard/history/${shared}/share`);
  setSharing(false);

  const plainPage = await app.get(s, `/dashboard/history/${plain}`);
  assert.ok(!hasShareButton(plainPage.html, plain), 'Share hidden when off');

  const sharedPage = await app.get(s, `/dashboard/history/${shared}`);
  const urls = shareUrls(sharedPage.html);
  assert.equal(urls.length, 1, 'link still shown');
  assert.ok(sharedPage.html.includes(`data-copy-link="${urls[0]}"`), 'Copy kept');
  assert.ok(hasRevoke(sharedPage.html, shared), 'Revoke kept');

  const { res, html } = await app.post(s, `/dashboard/history/${plain}/share`);
  assert.equal(res.status, 403);
  assert.match(html, /role="alert"[\s\S]*?Sharing is turned off\./);
  assert.ok(html.includes('data-field="label"'), 'the result page is re-rendered');
  assert.equal(app.context.shares.liveForAnalysis(plain), null, 'nothing created');

  const revoked = await app.post(s, `/dashboard/history/${shared}/unshare`);
  assert.equal(revoked.res.status, 303, 'revoke still works when off');
  assert.equal(app.context.shares.liveForAnalysis(shared), null);
});

test('a link that can no longer be derived shows the exact copy and no URL', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  app.context.sharesService.share(s.user.id, id);
  app.context.db.prepare('UPDATE result_shares SET token_hash = ? WHERE analysis_id = ?').run('0'.repeat(64), id);

  const page = await app.get(s, `/dashboard/history/${id}`);
  assert.ok(decodeEntities(page.html).includes(UNRESHOWABLE_COPY), 'exact un-re-showable copy');
  assert.equal(shareUrls(page.html).length, 0, 'no URL');
  assert.ok(!page.html.includes('data-copy-link'), 'no Copy button');
  assert.ok(hasRevoke(page.html, id), 'Revoke kept');
  assert.ok(!hasShareButton(page.html, id));

  const again = await app.post(s, `/dashboard/history/${id}/share`);
  assert.equal(again.res.status, 303);
  const after = await app.get(s, again.res.headers.get('location'));
  assert.ok(!decodeEntities(after.html).includes(UNRESHOWABLE_COPY), 'sharing again replaces the dead link');
  assert.equal(shareUrls(after.html).length, 1, 'the new link is shown');
  assert.notEqual(app.context.shares.liveForAnalysis(id).token_hash, '0'.repeat(64), 'a new live share');
});

test('share and unshare reject a missing CSRF token', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  assert.equal((await app.post(s, `/dashboard/history/${id}/share`, {}, { csrf: '' })).res.status, 403);
  assert.equal(app.context.shares.liveForAnalysis(id), null);
  app.context.sharesService.share(s.user.id, id);
  assert.equal((await app.post(s, `/dashboard/history/${id}/unshare`, {}, { csrf: '' })).res.status, 403);
  assert.ok(app.context.shares.liveForAnalysis(id));
});

test('History and Trash rows of shared results show the Shared pill', async () => {
  const s = await app.signedIn();
  const shared = insertAnalysis(app, s.user.id);
  insertAnalysis(app, s.user.id);
  const trashedShared = insertAnalysis(app, s.user.id);
  insertAnalysis(app, s.user.id);
  app.context.sharesService.share(s.user.id, shared);
  app.context.sharesService.share(s.user.id, trashedShared);
  app.context.analyses.trashOwned(trashedShared, s.user.id);

  const history = await app.get(s, '/dashboard/history');
  assert.equal(countAttr(history.html, 'data-history-row'), 3);
  assert.equal(countAttr(history.html, 'data-shared-pill'), 1);
  const sharedRow = history.html
    .split('data-history-row')
    .find((chunk) => chunk.includes(`/dashboard/history/${shared}"`));
  assert.ok(sharedRow.includes('data-shared-pill'), 'pill on the shared row');

  const trash = await app.get(s, '/dashboard/trash');
  assert.equal(countAttr(trash.html, 'data-trash-row'), 1);
  assert.equal(countAttr(trash.html, 'data-shared-pill'), 1, 'trashed shared result keeps its pill');
  assert.ok(!trash.html.includes(`/dashboard/history/${trashedShared}/share`), 'no Share in Trash');
});

test('the result page is not cached while it shows a share link', async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  app.context.sharesService.share(s.user.id, id);
  const shared = await app.get(s, `/dashboard/history/${id}`);
  assert.equal(shared.res.status, 200);
  assert.equal(shareUrls(shared.html).length, 1);
  assert.equal(shared.res.headers.get('cache-control'), 'no-store');

  app.context.db.prepare('UPDATE result_shares SET token_hash = ? WHERE analysis_id = ?').run('1'.repeat(64), id);
  const strip = await app.get(s, `/dashboard/history/${id}`);
  assert.equal(strip.res.headers.get('cache-control'), 'no-store');
});
