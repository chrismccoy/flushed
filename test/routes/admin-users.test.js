import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { countAttr, inviteTokenFrom, startApp, withApp } from '../helpers/http.js';
import { ROLES, ROLE_LABELS } from '../../domain/roles.js';
import { plural } from '../../lib/plural.js';
import { accountStatus, profileActions } from '../../routes/pages/admin/users.js';

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

const adminSession = (options = {}) => app.signedIn({ role: 'admin', ...options });

const followed = (target, session, posted) => target.get(session, posted.res.headers.get('location'));

test('non-admins get 404 on every admin page', async () => {
  const { user, ...s } = await app.signedIn();
  for (const p of ['/admin', '/admin/users', '/admin/invites', `/admin/users/${user.id}`]) {
    assert.equal((await app.get(s, p)).res.status, 404, p);
  }
  assert.equal(
    (await app.post(s, `/admin/users/${user.id}/credits`, { action: 'grant', amount: '5' })).res.status,
    404,
  );
});

test('overview shows stats', async () => {
  const admin = await adminSession();
  const { res, html } = await app.get(admin, '/admin');
  assert.equal(res.status, 200);
  assert.match(html, /Users/);
  assert.match(html, /Queue depth/);
  assert.match(html, /Failed jobs/);
  for (const stat of ['users', 'queue_depth', 'failed_jobs']) assert.match(html, new RegExp(`data-stat="${stat}"`));
});

test('the overview users line counts every role, admins first, then the disabled accounts', async () => {
  await withApp({}, async (fresh) => {
    const admin = await fresh.signedIn({ role: 'admin' });
    await fresh.createUser();
    const disabled = await fresh.createUser();
    fresh.context.users.setDisabled(disabled.id, true);
    const { html } = await fresh.get(admin, '/admin');
    const stats = fresh.context.usersService.stats();
    const counts = ROLES.toReversed().map((role) => plural(stats.byRole[role], ROLE_LABELS[role].toLowerCase()));
    assert.ok(html.includes(`${counts.join(', ')}, ${stats.disabled} disabled`), counts.join(', '));
    assert.ok(html.includes(`1 admin, 2 users, 1 disabled`));
  });
});

test('grant 2 credits shows balance and ledger entry with note; remove 5 caps to 0', async () => {
  const admin = await adminSession({ displayName: 'Ada Admin' });
  const bob = await app.createUser({ displayName: 'Bob' });
  let r = await app.post(admin, `/admin/users/${bob.id}/credits`, {
    action: 'grant',
    amount: '2',
    note: 'welcome gift',
  });
  assert.equal(r.res.status, 303);
  assert.match(r.res.headers.get('location'), new RegExp(`^/admin/users/${bob.id}\\?notice=`));
  assert.equal(app.context.credits.balance(bob.id), 2);
  r = await app.get(admin, `/admin/users/${bob.id}`);
  assert.match(r.html, /admin_grant/);
  assert.match(r.html, /welcome gift/);
  assert.match(r.html, /Ada Admin/);
  assert.match(r.html, /\+2/);

  r = await app.post(admin, `/admin/users/${bob.id}/credits`, { action: 'remove', amount: '5' });
  assert.equal(r.res.status, 303);
  assert.equal(r.res.headers.get('location'), `/admin/users/${bob.id}?notice=credits_emptied`);
  assert.equal(app.context.credits.balance(bob.id), 0);

  const rows = app.context.credits.ledger(bob.id).length;
  r = await app.post(admin, `/admin/users/${bob.id}/credits`, { action: 'remove', amount: '1' });
  assert.equal(r.res.status, 400);
  assert.match(r.html, /This user has no credits to remove\./);
  assert.equal(app.context.credits.ledger(bob.id).length, rows);
});

test('credit form validates amount, action and note', async () => {
  const admin = await adminSession();
  const bob = await app.createUser();
  for (const form of [
    { action: 'grant', amount: '0' },
    { action: 'grant', amount: '10001' },
    { action: 'grant', amount: '1.5' },
    { action: 'grant', amount: 'abc' },
    { action: 'steal', amount: '1' },
    { action: 'grant', amount: '1', note: 'x'.repeat(201) },
  ]) {
    const r = await app.post(admin, `/admin/users/${bob.id}/credits`, form);
    assert.equal(r.res.status, 400, JSON.stringify(form).slice(0, 60));
    assert.match(r.html, /role="alert"/);
  }
  assert.equal(app.context.credits.balance(bob.id), 0);
});

test('invite URL is shown once; list never contains the token', async () => {
  const admin = await adminSession();
  const posted = await app.post(admin, '/admin/invites', { role: 'user', label: 'for carol' });
  assert.equal(posted.res.status, 303);
  const { res, html } = await followed(app, admin, posted);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store', 'one-time link page is not cached');
  const url = /http:\/\/[^"<\s]+\/invite\/([A-Za-z0-9_-]+)/.exec(html);
  assert.ok(url, 'full url shown');
  const token = url[1];
  const list = await app.get(admin, '/admin/invites');
  assert.equal(list.res.status, 200);
  assert.ok(!list.html.includes(token));
  assert.match(list.html, /for carol/);
  assert.match(list.html, /pending/);
});

test('invite with role admin creates an admin on redeem; revoke blocks it', async () => {
  const admin = await adminSession();
  const created = await app.post(admin, '/admin/invites', { role: 'admin', label: 'admin to redeem' });
  const token = inviteTokenFrom((await followed(app, admin, created)).html);
  const reg = await app.postAnonymous(`/invite/${token}`, {
    display_name: 'New Admin',
    email: 'newadmin@example.com',
    password: 'a long enough password',
  });
  assert.equal(reg.status, 303);
  assert.equal(app.context.users.byEmail('newadmin@example.com').role, 'admin');

  const second = await app.post(admin, '/admin/invites', { role: 'user', label: 'user to revoke' });
  const t2 = inviteTokenFrom((await followed(app, admin, second)).html);
  const row = app.context.invitesService.list().find((i) => i.label === 'user to revoke');
  assert.equal(row.status, 'pending');
  const rev = await app.post(admin, `/admin/invites/${row.id}/revoke`);
  assert.equal(rev.res.status, 303);
  assert.match(rev.res.headers.get('location'), /^\/admin\/invites\?notice=/);
  assert.match(app.context.invitesService.problemForToken(t2) ?? '', /revoked/);

  const used = app.context.invitesService.list().find((i) => i.label === 'admin to redeem');
  assert.equal(used.status, 'used');
  for (const id of [row.id, used.id]) {
    const again = await app.post(admin, `/admin/invites/${id}/revoke`);
    assert.equal(again.res.status, 303, `${id}: already done`);
    assert.equal(again.res.headers.get('location'), '/admin/invites?notice=not_pending');
  }
  assert.equal((await app.post(admin, '/admin/invites/99999/revoke')).res.status, 404);
  assert.equal(app.context.invitesService.list().find((i) => i.id === used.id).status, 'used');
});

test('invite form rejects a bad role and a long label', async () => {
  const admin = await adminSession();
  assert.equal((await app.post(admin, '/admin/invites', { role: 'root' })).res.status, 400);
  assert.equal((await app.post(admin, '/admin/invites', { role: 'user', label: 'x'.repeat(81) })).res.status, 400);
});

test('deleting the only admin shows an error and keeps the user', async () => {
  await withApp({}, async (solo) => {
    const { user: admin, ...s } = await solo.signedIn({ role: 'admin' });
    const self = await solo.post(s, `/admin/users/${admin.id}/delete`);
    assert.equal(self.res.status, 400);
    assert.match(self.html, /You can&#39;t delete your own account\./);

    const other = await solo.createUser({ role: 'user' });
    await solo.post(s, `/admin/users/${other.id}/role`, { role: 'admin' });
    await solo.context.usersService.setRole(admin.id, 'user');
    const onlyAdminDelete = await solo.post(s, `/admin/users/${other.id}/delete`);
    assert.equal(onlyAdminDelete.res.status, 404);
    assert.throws(() => solo.context.usersService.remove(other.id), /At least one admin must remain\./);
    assert.ok(solo.context.users.byId(other.id));
  });
});

test('your own account: role change and disable answer 400 with the reason, and the page hides those controls', async () => {
  await withApp({}, async (solo) => {
    const { user: admin, ...s } = await solo.signedIn({ role: 'admin' });
    const bob = await solo.createUser({ role: 'user' });
    await solo.createUser({ role: 'admin' });
    const role = await solo.post(s, `/admin/users/${admin.id}/role`, { role: 'user' });
    assert.equal(role.res.status, 400);
    assert.match(role.html, /You can&#39;t change your own role\./);
    assert.equal(solo.context.users.byId(admin.id).role, 'admin');
    const dis = await solo.post(s, `/admin/users/${admin.id}/disable`);
    assert.equal(dis.res.status, 400);
    assert.match(dis.html, /You can&#39;t disable your own account\./);
    assert.equal(solo.context.users.byId(admin.id).disabled, 0);
    const page = (await solo.get(s, `/admin/users/${admin.id}`)).html;
    assert.match(page, /data-own-account/);
    assert.doesNotMatch(page, new RegExp(`/admin/users/${admin.id}/(disable|role|delete)"`));
    assert.ok(solo.context.users.byId(bob.id));
  });
});

test('delete needs a confirm page; POST removes the user', async () => {
  const admin = await adminSession();
  const bob = await app.createUser({ displayName: 'Doomed Dan' });
  const page = await app.get(admin, `/admin/users/${bob.id}/delete`);
  assert.equal(page.res.status, 200);
  assert.match(page.html, /Doomed Dan/);
  assert.ok(app.context.users.byId(bob.id));
  const r = await app.post(admin, `/admin/users/${bob.id}/delete`);
  assert.equal(r.res.status, 303);
  assert.equal(app.context.users.byId(bob.id), null);
});

test('reset link URL contains /reset/ and is not in the redirect', async () => {
  const admin = await adminSession();
  const bob = await app.createUser();
  const posted = await app.post(admin, `/admin/users/${bob.id}/reset-link`);
  assert.equal(posted.res.status, 303);
  assert.equal(posted.res.headers.get('location'), `/admin/users/${bob.id}`, 'no token in the redirect');
  const { res, html } = await followed(app, admin, posted);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store', 'one-time link page is not cached');
  assert.match(html, /http:\/\/[^"<\s]+\/reset\/[A-Za-z0-9_-]+/);
});

test('the one-time reset link does not leak into the empty ledger as a blank link', async () => {
  const admin = await adminSession();
  const bob = await app.createUser();
  const { html } = await followed(app, admin, await app.post(admin, `/admin/users/${bob.id}/reset-link`));
  const ledger = html.slice(html.indexOf('data-widget="ledger"'));
  assert.match(ledger, /No credit activity yet\./);
  assert.doesNotMatch(ledger, /<a href=""/);
});

test('disable, enable and role changes redirect with a whitelisted notice', async () => {
  const admin = await adminSession();
  const bob = await app.createUser();
  let r = await app.post(admin, `/admin/users/${bob.id}/disable`);
  assert.equal(r.res.status, 303);
  assert.equal(app.context.users.byId(bob.id).disabled, 1);
  r = await app.post(admin, `/admin/users/${bob.id}/enable`);
  assert.equal(app.context.users.byId(bob.id).disabled, 0);
  r = await app.post(admin, `/admin/users/${bob.id}/role`, { role: 'admin' });
  assert.equal(app.context.users.byId(bob.id).role, 'admin');
  const page = await app.get(admin, `/admin/users/${bob.id}?notice=__proto__`);
  assert.equal(page.res.status, 200);
  assert.ok(!page.html.includes('[object'));
  const ok = await app.get(admin, `/admin/users/${bob.id}?notice=role`);
  assert.match(ok.html, /Role updated\./);
});

test('bad user ids are 404', async () => {
  const admin = await adminSession();
  for (const id of ['abc', '0', '-1', '1.5', '99999']) {
    assert.equal((await app.get(admin, `/admin/users/${id}`)).res.status, 404, id);
  }
  assert.equal((await app.post(admin, '/admin/users/abc/disable')).res.status, 404);
});

test('users list shows people', async () => {
  const admin = await adminSession();
  const u = await app.createUser({ displayName: 'Listed Lou' });
  const { res, html } = await app.get(admin, '/admin/users');
  assert.equal(res.status, 200);
  assert.match(html, /Listed Lou/);
  assert.match(html, new RegExp(`/admin/users/${u.id}`));
});

test('with SETTINGS_ENC_KEY a pending invite has Copy with its link; used and revoked ones do not', async () => {
  await withApp({ SETTINGS_ENC_KEY: 'cd'.repeat(32) }, async (keyed) => {
    const s = await keyed.signedIn({ role: 'admin' });
    const create = async (form) =>
      inviteTokenFrom((await followed(keyed, s, await keyed.post(s, '/admin/invites', form))).html);
    const token = await create({ role: 'user', label: 'copy me' });
    const revokedToken = await create({ role: 'user' });
    const revokedId = keyed.context.invitesService.list().find((i) => i.label === null).id;
    await keyed.post(s, `/admin/invites/${revokedId}/revoke`);

    const list = await keyed.get(s, '/admin/invites');
    const { html } = list;
    assert.equal(list.res.headers.get('cache-control'), 'no-store', 'a page carrying links is not cached');
    assert.match(html, new RegExp(`data-copy-link="http://[^"]+/invite/${token}"`));
    assert.ok(!html.includes(revokedToken), 'a revoked invite has no Copy');
    assert.equal(countAttr(html, 'data-copy-link'), 1);
    assert.doesNotMatch(html, /data-copy-help/);
    assert.match(html, /src="\/js\/copy-link\.js"/);
  });
});

test('without SETTINGS_ENC_KEY the invites list has no Copy and says how to enable it', async () => {
  const admin = await adminSession();
  await app.post(admin, '/admin/invites', { role: 'user' });
  const list = await app.get(admin, '/admin/invites');
  assert.doesNotMatch(list.html, /data-copy-link=/);
  assert.match(list.html, /data-copy-help/);
  assert.notEqual(list.res.headers.get('cache-control'), 'no-store');
});

test('profileActions: the env admin gets none; your own account only the reset link (and Enable when disabled)', () => {
  const none = {
    canResetLink: false,
    canEnable: false,
    canDisable: false,
    canDelete: false,
    canChangeRole: false,
    ownAccountNote: false,
  };
  for (const isSelf of [true, false]) {
    for (const disabled of [true, false]) {
      assert.deepEqual(profileActions({ disabled, isSelf, managedByEnv: true }), none);
    }
  }
  assert.deepEqual(profileActions({ disabled: false, isSelf: true, managedByEnv: false }), {
    ...none,
    canResetLink: true,
    ownAccountNote: true,
  });
  assert.deepEqual(profileActions({ disabled: true, isSelf: true, managedByEnv: false }), {
    ...none,
    canResetLink: true,
    canEnable: true,
    ownAccountNote: true,
  });
  assert.deepEqual(profileActions({ disabled: false, isSelf: false, managedByEnv: false }), {
    ...none,
    canResetLink: true,
    canDisable: true,
    canDelete: true,
    canChangeRole: true,
  });
  assert.deepEqual(profileActions({ disabled: true, isSelf: false, managedByEnv: false }), {
    ...none,
    canResetLink: true,
    canEnable: true,
    canDelete: true,
    canChangeRole: true,
  });
});

test('accountStatus: a red Disabled pill for a disabled account, else a green Active one', () => {
  assert.deepEqual(accountStatus(1), { text: 'Disabled', tone: 'red' });
  assert.deepEqual(accountStatus(true), { text: 'Disabled', tone: 'red' });
  assert.deepEqual(accountStatus(0), { text: 'Active', tone: 'green' });
  assert.deepEqual(accountStatus(false), { text: 'Active', tone: 'green' });
});
