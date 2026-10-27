import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countAttr, olderHref, withApp } from '../helpers/http.js';
import { insertAnalysis } from '../helpers/fixtures.js';

function addResults(app, userId, n) {
  return Array.from({ length: n }, () => insertAnalysis(app, userId));
}

function saveSettings(app, admin, fields) {
  return app.post(admin, '/admin/settings', { openai_model: 'gpt-6-luna', public_sharing: 'on', ...fields });
}

test('ITEMS_PER_PAGE=5 pages History as 5 then 2', async () => {
  await withApp({ ITEMS_PER_PAGE: '5' }, async (app) => {
    const { user, ...s } = await app.signedIn();
    addResults(app, user.id, 7);
    const first = await app.get(s, '/dashboard/history');
    assert.equal(countAttr(first.html, 'data-history-row'), 5);
    const older = olderHref(first.html);
    assert.match(older, /^\/dashboard\/history\?before_id=\d+$/);
    const second = await app.get(s, older);
    assert.equal(countAttr(second.html, 'data-history-row'), 2);
    assert.equal(olderHref(second.html), null);
  });
});

test('the Settings override wins while its switch is on, for every paged list', async () => {
  await withApp({ ITEMS_PER_PAGE: '25' }, async (app) => {
    const { user, ...s } = await app.signedIn();
    const admin = await app.signedIn({ role: 'admin' });
    const ids = addResults(app, user.id, 8);
    for (const id of ids.slice(0, 7)) app.context.sharesService.share(user.id, id);
    for (const id of ids.slice(0, 6)) app.context.resultsService.trashOwned(id, user.id);

    let r = await saveSettings(app, admin, { override_items_per_page: 'on', items_per_page: '5' });
    assert.equal(r.res.status, 303);
    assert.deepEqual(app.context.effectiveConfigService.pageSize(), { value: 5, source: 'settings' });

    r = await app.get(admin, '/admin/results');
    assert.equal(countAttr(r.html, 'data-result-row'), 2, 'only 2 live results');
    r = await app.get(admin, '/admin/shares');
    assert.equal(countAttr(r.html, 'data-share-row'), 5);
    assert.ok(olderHref(r.html));
    r = await app.get(s, '/dashboard/trash');
    assert.equal(countAttr(r.html, 'data-trash-row'), 5);
    assert.ok(olderHref(r.html));

    await saveSettings(app, admin, { items_per_page: '' });
    assert.deepEqual(app.context.effectiveConfigService.pageSize(), { value: 25, source: 'env' });
    assert.equal(app.context.settingsService.current().itemsPerPage, 5);
    r = await app.get(s, '/dashboard/trash');
    assert.equal(countAttr(r.html, 'data-trash-row'), 6);
  });
});

test('Settings shows the field, the switch and the size in effect; a bad number answers 400', async () => {
  await withApp({ ITEMS_PER_PAGE: '30' }, async (app) => {
    const admin = await app.signedIn({ role: 'admin' });
    let r = await app.get(admin, '/admin/settings');
    assert.match(r.html, /name="items_per_page"/);
    assert.match(r.html, /name="override_items_per_page"/);
    assert.match(r.html, /data-items-per-page>30 \(\.env\)</);

    r = await saveSettings(app, admin, { override_items_per_page: 'on', items_per_page: '500' });
    assert.equal(r.res.status, 400);
    assert.match(r.html, /Enter a number from 5 to 100\./);
    assert.match(r.html, /name="items_per_page"[^>]*value="500"/, 'the form keeps what was typed');
    assert.equal(app.context.settingsService.current().itemsPerPage, null);

    await saveSettings(app, admin, { override_items_per_page: 'on', items_per_page: '40' });
    r = await app.get(admin, '/admin/settings');
    assert.match(r.html, /data-items-per-page>40 \(Settings\)</);
  });
});

test('at the largest size (100) a 101st row still gives an Older link', async () => {
  await withApp({ ITEMS_PER_PAGE: '100' }, async (app) => {
    const { user, ...s } = await app.signedIn();
    addResults(app, user.id, 101);
    const r = await app.get(s, '/dashboard/history');
    assert.equal(countAttr(r.html, 'data-history-row'), 100);
    assert.ok(olderHref(r.html), 'the repository must allow fetching page size + 1 rows');
  });
});
