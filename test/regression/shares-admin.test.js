import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, withApp } from '../helpers/http.js';
import { buildContext } from '../helpers/context.js';
import { insertAnalysis, insertBareUser } from '../helpers/fixtures.js';
import { createSharesRepository } from '../../db/shares.repository.js';
import { createInvitesService } from '../../services/invites.service.js';
import { ValidationError } from '../../lib/errors.js';
import { hashToken } from '../../lib/tokens.js';

const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const TIMEOUT = { timeout: 30_000 };

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

const adminSession = (options = {}) => app.signedIn({ role: 'admin', ...options });

function patch(t, target, name, replacement) {
  const original = target[name];
  target[name] = replacement;
  t.after(() => {
    target[name] = original;
  });
}

test(
  'bug 5: recordView stores IPv4 as /24, IPv6 as /48, IPv4-mapped IPv6 as IPv4 /24, and drops non-IPs',
  TIMEOUT,
  () => {
    const { db, context } = buildContext();
    const owner = insertBareUser(db, { email: 'ip-owner@example.com' });
    const analysisId = insertAnalysis(context, owner);
    const shares = createSharesRepository(db);
    const id = shares.insert({ analysisId, token: 'ip-token', nonce: 'ip-nonce' });
    const cases = [
      ['203.0.113.77', '203.0.113.0'],
      ['::ffff:198.51.100.23', '198.51.100.0'],
      ['::FFFF:c633:6417', '198.51.100.0'],
      ['2001:db8:abcd:12:3456::1', '2001:db8:abcd::'],
      ['2001:0db8:0000:0000::1', '2001:db8::'],
      ['2001:0:5::9', '2001:0:5::'],
      ['::1', '::'],
      ['fe80::1%eth0', 'fe80::'],
      ['64:ff9b::192.0.2.1', '64:ff9b::'],
      ['not-an-ip', null],
      ['1.2.3.4, 5.6.7.8', null],
      [null, null],
      [undefined, null],
    ];
    for (const [ip] of cases) shares.recordView(id, { ip, userAgent: CHROME });
    const stored = shares
      .views(id, 100)
      .toSorted((a, b) => a.id - b.id)
      .map((view) => view.ip);
    assert.deepEqual(
      stored,
      cases.map(([, expected]) => expected),
    );
  },
);

test('bug 5: a public visit to /s/:token records the truncated client IP', TIMEOUT, async () => {
  const owner = await app.createUser();
  const analysisId = insertAnalysis(app, owner.id);
  const { token } = app.context.sharesService.share(owner.id, analysisId);
  const res = await app.request(`/s/${token}`, { headers: { 'user-agent': CHROME } });
  assert.equal(res.status, 200);
  await res.text();
  const shareId = app.context.shares.liveForAnalysis(analysisId).id;
  const [view] = app.context.shares.views(shareId);
  assert.ok(view, 'the visit was recorded');
  assert.ok(['127.0.0.0', '::'].includes(view.ip), `stored ${view.ip}`);
});

test('bug 17: share() after a secret change revokes the stale share and returns a new working link', TIMEOUT, () => {
  const { db, context } = buildContext();
  const owner = context.users.byId(insertBareUser(db, { email: 'rotate@example.com' }));
  const analysisId = insertAnalysis(context, owner.id);
  const first = context.sharesService.share(owner.id, analysisId);
  const oldShare = context.shares.liveForAnalysis(analysisId);

  const rotated = buildContext({ db, secret: 'a rotated secret' }).context.sharesService;
  const again = rotated.share(owner.id, analysisId);
  assert.match(again.token ?? '', /^[A-Za-z0-9_-]{32}$/, 'a new token is handed out');
  assert.notEqual(again.token, first.token);
  assert.ok(context.shares.byId(oldShare.id).revoked_at, 'the stale share is revoked');
  const live = context.shares.liveForAnalysis(analysisId);
  assert.notEqual(live.id, oldShare.id);
  assert.equal(live.token_hash, hashToken(again.token));
  assert.equal(rotated.open(again.token, { userAgent: CHROME, record: false }).id, analysisId);
  assert.equal(rotated.linkFor(owner.id, analysisId).token, again.token, 'the new link can be shown again');
  assert.equal(context.shares.countLive(), 1);
});

test(
  'bug 18: redeem rethrows constraint errors other than UNIQUE instead of the duplicate-email message',
  TIMEOUT,
  async () => {
    const { db, context } = buildContext();
    const adminId = insertBareUser(db, { email: 'inv-admin@example.com', role: 'admin' });
    const failing = (code) => ({
      ...context.users,
      insert: () => {
        throw Object.assign(new Error(`constraint failed (${code})`), { code });
      },
    });
    const form = { email: 'fresh@example.com', displayName: 'Fresh', password: 'long enough password' };
    for (const code of ['SQLITE_CONSTRAINT_CHECK', 'SQLITE_CONSTRAINT_NOTNULL', 'SQLITE_CONSTRAINT_FOREIGNKEY']) {
      const service = createInvitesService({
        db,
        invites: context.invites,
        users: failing(code),
        authService: context.authService,
      });
      const { token } = service.create({ role: 'user', createdBy: adminId });
      await assert.rejects(service.redeem(token, form), (error) => {
        assert.ok(!(error instanceof ValidationError), `${code} is not a validation error`);
        assert.equal(error.code, code);
        return true;
      });
    }
    const unique = createInvitesService({
      db,
      invites: context.invites,
      users: failing('SQLITE_CONSTRAINT_UNIQUE'),
      authService: context.authService,
    });
    const { token } = unique.create({ role: 'user', createdBy: adminId });
    await assert.rejects(unique.redeem(token, form), {
      name: 'ValidationError',
      message: 'An account with that email already exists.',
    });
  },
);

test('bug 34: a validation error while sharing re-renders with 400 and the message', TIMEOUT, async (t) => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  patch(t, app.context.sharesService, 'share', () => {
    throw new ValidationError('Share refused for a test reason.');
  });
  const { res, html } = await app.post(s, `/dashboard/history/${id}/share`);
  assert.equal(res.status, 400);
  assert.match(html, /Share refused for a test reason\./);
});

test(
  'bug 35: revoking an already revoked or used invite redirects with a notice; a missing one is 404',
  TIMEOUT,
  async () => {
    const admin = await adminSession();
    const revoked = app.context.invitesService.create({ role: 'user', label: 'twice', createdBy: admin.user.id });
    const first = await app.post(admin, `/admin/invites/${revoked.id}/revoke`);
    assert.equal(first.res.status, 303);
    const second = await app.post(admin, `/admin/invites/${revoked.id}/revoke`);
    assert.equal(second.res.status, 303, 'double submit is not a 404');
    const location = second.res.headers.get('location');
    assert.match(location, /^\/admin\/invites\?notice=/);
    const page = await app.get(admin, location);
    assert.equal(page.res.status, 200);
    assert.match(page.html, /no longer pending/);

    const used = app.context.invitesService.create({ role: 'user', createdBy: admin.user.id });
    await app.context.invitesService.redeem(used.token, {
      email: 'used-invite@example.com',
      displayName: 'Used',
      password: 'long enough password',
    });
    assert.equal((await app.post(admin, `/admin/invites/${used.id}/revoke`)).res.status, 303);
    assert.equal(app.context.invitesService.list().find((i) => i.id === used.id).status, 'used');
    assert.equal((await app.post(admin, '/admin/invites/999999/revoke')).res.status, 404);
  },
);

test('bug 35: unsharing a result whose link is already revoked redirects with a notice', TIMEOUT, async () => {
  const s = await app.signedIn();
  const id = insertAnalysis(app, s.user.id);
  app.context.sharesService.share(s.user.id, id);
  assert.equal((await app.post(s, `/dashboard/history/${id}/unshare`)).res.status, 303);
  const again = await app.post(s, `/dashboard/history/${id}/unshare`);
  assert.equal(again.res.status, 303, 'double submit is not a 404');
  const location = again.res.headers.get('location');
  assert.match(location, new RegExp(`^/dashboard/history/${id}\\?notice=`));
  const page = await app.get(s, location);
  assert.match(page.html, /already revoked/);

  const other = await app.signedIn();
  assert.equal((await app.post(other, `/dashboard/history/${id}/unshare`)).res.status, 404, "another user's result");
});

test('bug 36: a failed delete re-renders the delete confirmation page with the error', TIMEOUT, async (t) => {
  const admin = await adminSession({ displayName: 'Deleting Dee' });
  const self = await app.post(admin, `/admin/users/${admin.user.id}/delete`);
  assert.equal(self.res.status, 400);
  assert.match(self.html, /Delete Deleting Dee\?/, 'the confirmation page');
  assert.doesNotMatch(self.html, /data-widget="ledger"/, 'not the profile page');

  const bob = await app.createUser({ displayName: 'Bob Keep' });
  patch(t, app.context.usersService, 'remove', () => {
    throw new ValidationError('Delete refused for a test reason.');
  });
  const refused = await app.post(admin, `/admin/users/${bob.id}/delete`);
  assert.equal(refused.res.status, 400);
  assert.match(refused.html, /Delete Bob Keep\?/);
  assert.match(refused.html, /Delete refused for a test reason\./);
  assert.doesNotMatch(refused.html, /data-widget="ledger"/);
});

test('bug 36: only the credits route refills the credits form after an error', TIMEOUT, async () => {
  const admin = await adminSession();
  const marker = 'zz-refill-marker';
  const disable = await app.post(admin, `/admin/users/${admin.user.id}/disable`, { amount: '77', note: marker });
  assert.equal(disable.res.status, 400);
  assert.ok(!disable.html.includes(marker), 'the disable body is not echoed into the credits form');

  const bob = await app.createUser();
  const credits = await app.post(admin, `/admin/users/${bob.id}/credits`, {
    action: 'grant',
    amount: 'lots',
    note: marker,
  });
  assert.equal(credits.res.status, 400);
  assert.ok(credits.html.includes(marker), 'the credits form keeps what was typed');
});

const linkFrom = (html, kind) => new RegExp(`http://[^"<\\s]+/${kind}/([A-Za-z0-9_-]+)`).exec(html)?.[1] ?? null;

test(
  'bug 37: reset-link POST redirects without the token; the link is shown once and refresh issues nothing',
  TIMEOUT,
  async () => {
    const admin = await adminSession();
    const bob = await app.createUser();
    const countTokens = () =>
      app.context.db.prepare('SELECT COUNT(*) AS n FROM reset_tokens WHERE user_id = ?').get(bob.id).n;
    const { res, html } = await app.post(admin, `/admin/users/${bob.id}/reset-link`);
    assert.equal(res.status, 303);
    const location = res.headers.get('location');
    assert.equal(location, `/admin/users/${bob.id}`);
    assert.equal(linkFrom(html, 'reset'), null, 'the redirect body carries no link');
    assert.equal(countTokens(), 1);

    const other = await adminSession();
    const elsewhere = await app.get(other, location);
    assert.equal(linkFrom(elsewhere.html, 'reset'), null, 'another admin session does not see it');

    const shown = await app.get(admin, location);
    assert.equal(shown.res.status, 200);
    assert.equal(shown.res.headers.get('cache-control'), 'no-store');
    assert.match(shown.html, /data-one-time-link/);
    const token = linkFrom(shown.html, 'reset');
    assert.ok(token, 'the link is shown after the redirect');
    assert.equal(app.context.resetService.problemForToken(token), null, 'the shown link works');

    const refreshed = await app.get(admin, location);
    assert.equal(refreshed.res.status, 200);
    assert.equal(linkFrom(refreshed.html, 'reset'), null, 'shown only once');
    assert.equal(countTokens(), 1, 'a refresh issues no new token');
    assert.equal(app.context.resetService.problemForToken(token), null, 'the first link still works');
  },
);

test(
  'bug 37: invite POST redirects without the token; the link is shown once and refresh creates nothing',
  TIMEOUT,
  async () => {
    const admin = await adminSession();
    const before = app.context.invitesService.list().length;
    const { res, html } = await app.post(admin, '/admin/invites', { role: 'user', label: 'prg invite' });
    assert.equal(res.status, 303);
    const location = res.headers.get('location');
    assert.match(location, /^\/admin\/invites\?created=\d+$/);
    assert.equal(linkFrom(html, 'invite'), null);
    assert.equal(app.context.invitesService.list().length, before + 1);

    const shown = await app.get(admin, location);
    assert.equal(shown.res.status, 200);
    assert.equal(shown.res.headers.get('cache-control'), 'no-store');
    const token = linkFrom(shown.html, 'invite');
    assert.ok(token, 'the link is shown after the redirect');
    assert.equal(app.context.invitesService.problemForToken(token), null);
    assert.ok(!location.includes(token), 'the token is not in the URL');

    const refreshed = await app.get(admin, location);
    assert.equal(linkFrom(refreshed.html, 'invite'), null, 'shown only once');
    assert.equal(app.context.invitesService.list().length, before + 1, 'a refresh creates no invite');
  },
);

test(
  'bug 37: with SETTINGS_ENC_KEY the invite list still offers Copy after the one-time box is gone',
  TIMEOUT,
  async () => {
    await withApp({ SETTINGS_ENC_KEY: 'ab'.repeat(32) }, async (keyed) => {
      const s = await keyed.signedIn({ role: 'admin' });
      const { res } = await keyed.post(s, '/admin/invites', { role: 'user', label: 'keyed' });
      assert.equal(res.status, 303);
      const shown = await keyed.get(s, res.headers.get('location'));
      const token = linkFrom(shown.html, 'invite');
      assert.ok(token);
      const later = await keyed.get(s, res.headers.get('location'));
      assert.doesNotMatch(later.html, /data-one-time-link/);
      assert.ok(later.html.includes(`data-copy-link="http://`) && later.html.includes(token), 'Copy keeps the link');
    });
  },
);

test('bug 38: the admin shares list and detail rebuild links without extra byId queries', TIMEOUT, async (t) => {
  const admin = await adminSession();
  const tokens = [];
  for (let i = 0; i < 3; i += 1) {
    const owner = await app.createUser();
    const analysisId = insertAnalysis(app, owner.id);
    tokens.push({ analysisId, token: app.context.sharesService.share(owner.id, analysisId).token });
  }
  let calls = 0;
  const original = app.context.shares.byId;
  patch(t, app.context.shares, 'byId', (id) => {
    calls += 1;
    return original(id);
  });
  const { res, html } = await app.get(admin, '/admin/shares');
  assert.equal(res.status, 200);
  for (const { token } of tokens) assert.ok(html.includes(`/s/${token}`), 'every link is shown');
  assert.equal(calls, 0, 'no per-row byId lookup');

  const shareId = app.context.shares.liveForAnalysis(tokens[0].analysisId).id;
  const detail = await app.get(admin, `/admin/shares/${shareId}`);
  assert.equal(detail.res.status, 200);
  assert.ok(detail.html.includes(`/s/${tokens[0].token}`));
  assert.equal(calls, 0, 'the detail page needs no byId lookup either');
  assert.ok(!html.includes('token_hash') && !html.includes('nonce'));
});
