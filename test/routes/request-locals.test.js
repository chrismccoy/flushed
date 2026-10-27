import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avatarInitial, pageLocals } from '../../routes/request-locals.js';
import { withApp } from '../helpers/http.js';
import { fakeResponse } from '../helpers/fake-response.js';

function run(user) {
  const calls = { balance: 0, trash: 0, shares: 0 };
  const middleware = pageLocals({
    creditsService: { balance: () => (calls.balance += 1) && 7 },
    resultsService: { countTrashed: () => (calls.trash += 1) && 2 },
    sharesService: { countLive: () => (calls.shares += 1) && 3 },
  });
  const { res } = fakeResponse();
  middleware({ user, path: '/x' }, res, () => {});
  return { locals: res.locals, calls };
}

test('nothing is queried until a value is read, and each query runs once', () => {
  const { locals, calls } = run({ id: 1, role: 'user' });
  assert.deepEqual(calls, { balance: 0, trash: 0, shares: 0 }, 'a redirect or JSON reply runs no query');
  assert.equal(locals.balance, 7);
  assert.equal(locals.balance, 7);
  assert.deepEqual(locals.navCounts, { trash: 2 });
  assert.deepEqual(calls, { balance: 1, trash: 1, shares: 0 }, 'the shares count is for admins only');
  assert.deepEqual({ ...locals }.balance, 7, 'copied like Express does when rendering');
});

test('admins also get the live shares count, queried once and lazily', () => {
  const { locals, calls } = run({ id: 1, role: 'admin' });
  assert.equal(calls.shares, 0);
  assert.deepEqual(locals.navCounts, { trash: 2, shares: 3 });
  assert.deepEqual(locals.navCounts, { trash: 2, shares: 3 });
  assert.equal(calls.shares, 1);
});

test('avatarInitial: the first whole character, upper-cased; never half a surrogate pair', () => {
  assert.equal(avatarInitial('amy'), 'A');
  assert.equal(avatarInitial('émile'), 'É');
  assert.equal(avatarInitial('😀 Smile'), '😀');
  assert.equal(avatarInitial('𝒶bc'), '𝒶');
  assert.equal(avatarInitial(''), '');
  assert.equal(avatarInitial(undefined), '');
});

test('the avatar initial follows the signed-in user, empty when signed out', () => {
  assert.equal(run({ id: 1, role: 'user', display_name: 'zoe' }).locals.avatarInitial, 'Z');
  assert.equal(run(null).locals.avatarInitial, '');
});

test('signed out: no balance and no badges, without queries', () => {
  const { locals, calls } = run(null);
  assert.equal(locals.balance, null);
  assert.deepEqual(locals.navCounts, {});
  assert.deepEqual(calls, { balance: 0, trash: 0, shares: 0 });
});

test('the active nav link uses the path seen by the middleware, even if a mounted router rewrites req.path', () => {
  const middleware = pageLocals({
    creditsService: { balance: () => 0 },
    resultsService: { countTrashed: () => 0 },
    sharesService: { countLive: () => 0 },
  });
  const req = { user: { id: 1, role: 'admin' }, path: '/admin/prompts' };
  const { res } = fakeResponse();
  middleware(req, res, () => {});
  req.path = '/prompts'; 
  const active = res.locals.nav.flatMap((group) => group.links).filter((link) => link.on);
  assert.deepEqual(
    active.map((link) => link.href),
    ['/admin/prompts'],
  );
});

test('admin pages mark their own sidebar link as the current page', async () => {
  await withApp({}, async (app) => {
    const admin = await app.signedIn({ role: 'admin' });
    assert.equal(admin.user.role, 'admin');
    for (const path of ['/admin', '/admin/prompts', '/admin/settings', '/dashboard']) {
      const { html } = await app.get(admin, path);
      const current = [...html.matchAll(/<a href="([^"]+)" aria-current="page"/g)].map((m) => m[1]);
      assert.deepEqual(current, [path], path);
    }
  });
});

test('the phone nav strip marks the current page with aria-current, like the sidebar', async () => {
  await withApp({}, async (app) => {
    const admin = await app.signedIn({ role: 'admin' });
    for (const path of ['/admin', '/admin/settings', '/dashboard', '/dashboard/history']) {
      const { html } = await app.get(admin, path);
      const strip = html.slice(html.indexOf('lg:hidden" aria-label="Main"'));
      assert.ok(strip.length < html.length, `${path}: phone nav found`);
      const current = [...strip.matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g)].map((m) => m[1]);
      assert.deepEqual(current, [path], path);
    }
  });
});
