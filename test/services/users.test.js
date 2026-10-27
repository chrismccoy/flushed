import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildContext } from '../helpers/context.js';
import { insertBareUser, later } from '../helpers/fixtures.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { ENV_ADMIN_MESSAGE } from '../../domain/env-admin.js';

const LAST_ADMIN = 'At least one admin must remain.';
const isLastAdmin = (e) => e instanceof ValidationError && e.message === LAST_ADMIN;

function build(env = {}) {
  const { db, context } = buildContext({ env });
  const dropped = [];
  context.queueService.dropForUser = (id) => dropped.push(id);
  const { users, sessions, usersService: service, invitesService } = context;
  const makeUser = (email, role = 'user') => users.byId(insertBareUser(db, { email, role }));
  const sessionCount = (id) => db.prepare('SELECT COUNT(*) AS c FROM sessions WHERE user_id = ?').get(id).c;
  return { db, users, sessions, service, invitesService, dropped, makeUser, sessionCount };
}

let fx;
beforeEach(() => {
  fx = build();
});

test('removing, demoting or disabling the last admin throws', () => {
  const admin = fx.makeUser('admin@x.com', 'admin');
  assert.throws(() => fx.service.remove(admin.id), isLastAdmin);
  assert.throws(() => fx.service.setRole(admin.id, 'user'), isLastAdmin);
  assert.throws(() => fx.service.disable(admin.id), isLastAdmin);
  const after = fx.users.byId(admin.id);
  assert.equal(after.role, 'admin');
  assert.equal(after.disabled, 0);
  assert.deepEqual(fx.dropped, []);
});

test('an admin cannot disable, demote or delete their own account, even with another admin present', () => {
  const a = fx.makeUser('self-a@x.com', 'admin');
  fx.makeUser('self-b@x.com', 'admin');
  const own = (text) => (error) => error instanceof ValidationError && error.publicMessage === text;
  assert.throws(() => fx.service.disable(a.id, a.id), own("You can't disable your own account."));
  assert.throws(() => fx.service.setRole(a.id, 'user', a.id), own("You can't change your own role."));
  assert.throws(() => fx.service.remove(a.id, a.id), own("You can't delete your own account."));
  const after = fx.users.byId(a.id);
  assert.equal(after.role, 'admin');
  assert.equal(after.disabled, 0);
});

test('a disabled admin does not count toward the last enabled admin', () => {
  const a = fx.makeUser('a@x.com', 'admin');
  const b = fx.makeUser('b@x.com', 'admin');
  fx.users.setDisabled(b.id, true);
  assert.throws(() => fx.service.setRole(a.id, 'user'), isLastAdmin);
  fx.service.setRole(b.id, 'user', a.id);
  assert.equal(fx.users.byId(b.id).role, 'user');
});

test('with two admins one can be demoted, disabled or removed', () => {
  const a = fx.makeUser('a@x.com', 'admin');
  const b = fx.makeUser('b@x.com', 'admin');
  fx.service.disable(b.id, a.id);
  assert.equal(fx.users.byId(b.id).disabled, 1);
  fx.service.enable(b.id);
  assert.equal(fx.users.byId(b.id).disabled, 0);
  fx.service.setRole(b.id, 'user', a.id);
  assert.equal(fx.users.byId(b.id).role, 'user');
  fx.service.setRole(b.id, 'admin', a.id);
  fx.service.remove(b.id, a.id);
  assert.equal(fx.users.byId(b.id), null);
});

test('disable revokes sessions and drops queued jobs', () => {
  const admin = fx.makeUser('admin@x.com', 'admin');
  const u = fx.makeUser('u@x.com');
  fx.sessions.create(u.id, later());
  fx.sessions.create(admin.id, later());
  fx.service.disable(u.id, admin.id);
  assert.equal(fx.sessionCount(u.id), 0);
  assert.equal(fx.sessionCount(admin.id), 1);
  assert.deepEqual(fx.dropped, [u.id]);
});

test('remove revokes sessions, drops queued jobs and deletes the user', () => {
  const admin = fx.makeUser('admin@x.com', 'admin');
  const u = fx.makeUser('u@x.com');
  fx.sessions.create(u.id, later());
  fx.service.remove(u.id, admin.id);
  assert.equal(fx.users.byId(u.id), null);
  assert.equal(fx.sessionCount(u.id), 0);
  assert.deepEqual(fx.dropped, [u.id]);
});

test('unknown user and invalid role are rejected', () => {
  const admin = fx.makeUser('admin@x.com', 'admin');
  assert.throws(() => fx.service.disable(9999, admin.id), NotFoundError);
  assert.throws(() => fx.service.remove(9999, admin.id), NotFoundError);
  assert.throws(() => fx.service.setRole(admin.id, 'root', admin.id), ValidationError);
});

test('remove revokes the pending invites the user created, including admin invites', async () => {
  const a1 = fx.makeUser('a1@x.com', 'admin');
  const a2 = fx.makeUser('a2@x.com', 'admin');
  const adminInvite = fx.invitesService.create({ role: 'admin', createdBy: a2.id });
  const userInvite = fx.invitesService.create({ role: 'user', createdBy: a2.id });
  const othersInvite = fx.invitesService.create({ role: 'user', createdBy: a1.id });
  const usedInvite = fx.invitesService.create({ role: 'user', createdBy: a2.id });
  await fx.invitesService.redeem(usedInvite.token, { email: 'n@x.com', displayName: 'N', password: 'long-enough-pw' });

  fx.service.remove(a2.id, a1.id);

  const REVOKED = 'This invite link has been revoked.';
  assert.equal(fx.invitesService.problemForToken(adminInvite.token), REVOKED);
  assert.equal(fx.invitesService.problemForToken(userInvite.token), REVOKED);
  await assert.rejects(
    fx.invitesService.redeem(adminInvite.token, { email: 'evil@x.com', displayName: 'E', password: 'long-enough-pw' }),
    { name: 'ValidationError', message: REVOKED },
  );
  assert.equal(fx.users.byEmail('evil@x.com'), null);
  assert.equal(fx.invitesService.problemForToken(othersInvite.token), null, "another admin's invite stays live");
  assert.equal(fx.invitesService.problemForToken(usedInvite.token), 'This invite link has already been used.');
});

test('remove rolls back sessions and invites when deleting the user fails', () => {
  const a1 = fx.makeUser('a1@x.com', 'admin');
  const u = fx.makeUser('u@x.com', 'admin');
  fx.sessions.create(u.id, later());
  const inv = fx.invitesService.create({ role: 'user', createdBy: u.id });
  const original = fx.users.remove;
  fx.users.remove = () => {
    throw new Error('disk full');
  };
  try {
    assert.throws(() => fx.service.remove(u.id, a1.id), /disk full/);
  } finally {
    fx.users.remove = original;
  }
  assert.equal(fx.sessionCount(u.id), 1);
  assert.equal(fx.invitesService.problemForToken(inv.token), null);
});

const isEnvAdminRefusal = (e) => e instanceof ValidationError && e.message === ENV_ADMIN_MESSAGE;

test('the env admin cannot be disabled, have its role changed or be deleted', () => {
  fx = build({ ADMIN_EMAIL: 'owner@x.com', ADMIN_PASSWORD: 'owner long password' });
  const { service } = fx;
  const owner = fx.makeUser('owner@x.com', 'admin');
  const other = fx.makeUser('other@x.com', 'admin');
  const user = fx.makeUser('u@x.com');
  assert.equal(service.isEnvAdmin(owner), true);
  assert.equal(service.isEnvAdmin(other), false);
  assert.throws(() => service.disable(owner.id, other.id), isEnvAdminRefusal);
  assert.throws(() => service.setRole(owner.id, 'user', other.id), isEnvAdminRefusal);
  assert.throws(() => service.setRole(owner.id, 'admin', other.id), isEnvAdminRefusal);
  assert.throws(() => service.remove(owner.id, other.id), isEnvAdminRefusal);
  assert.throws(() => service.assertManageable(owner), isEnvAdminRefusal);
  const after = fx.users.byId(owner.id);
  assert.equal(after.role, 'admin');
  assert.equal(after.disabled, 0);
  assert.deepEqual(fx.dropped, []);
  service.setRole(user.id, 'admin', owner.id);
  service.disable(other.id, owner.id);
  service.remove(user.id, owner.id);
  assert.doesNotThrow(() => service.assertManageable(other));
});

test('without an env admin nobody is protected', () => {
  const a = fx.makeUser('a@x.com', 'admin');
  const b = fx.makeUser('b@x.com', 'admin');
  assert.equal(fx.service.isEnvAdmin(a), false);
  fx.service.disable(b.id, a.id);
  assert.equal(fx.users.byId(b.id).disabled, 1);
});
