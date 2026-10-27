import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from '../helpers/db.js';
import { insertBareUser, later } from '../helpers/fixtures.js';
import { createUsersRepository } from '../../db/users.repository.js';
import { createSessionsRepository } from '../../db/sessions.repository.js';
import { createSettingsRepository } from '../../db/settings.repository.js';
import { createJobsRepository } from '../../db/jobs.repository.js';
import { createCreditsRepository } from '../../db/credits.repository.js';
import { createInvitesRepository } from '../../db/invites.repository.js';
import { createResetTokensRepository } from '../../db/reset-tokens.repository.js';
import { createVersionsRepository } from '../../db/versions.repository.js';
import { hashToken } from '../../lib/tokens.js';

function makeUser(users, email = 'a@b.co', role = 'user') {
  return users.insert({ email, displayName: 'A', passwordHash: 'h', role });
}

test('users: email normalised, lookup, role, disabled, admin count, remove', () => {
  const users = createUsersRepository(freshDb());
  const id = makeUser(users, '  Foo@Bar.COM ');
  assert.equal(users.byEmail('foo@bar.com').id, id);
  assert.equal(users.byEmail(' FOO@bar.com ').display_name, 'A');
  assert.equal(users.passwordHashById(id), 'h');
  assert.ok(!('password_hash' in users.byId(id)), 'finders never return the hash');
  assert.ok(!('password_hash' in users.byEmail('foo@bar.com')));
  assert.ok(users.all().every((u) => !('password_hash' in u)));
  assert.equal(users.passwordHashById(999), null);
  assert.equal(users.byId(999), null);
  const admin = makeUser(users, 'adm@x.co', 'admin');
  assert.equal(users.countActiveAdmins(), 1);
  users.setDisabled(admin, true);
  assert.equal(users.countActiveAdmins(), 0);
  users.setDisabled(admin, false);
  users.setRole(id, 'admin');
  assert.equal(users.countActiveAdmins(), 2);
  assert.equal(users.setPassword(id, 'h2'), true);
  assert.equal(users.passwordHashById(id), 'h2');
  assert.equal(users.setPassword(999, 'h3'), false, 'mutations report a missing user');
  assert.equal(users.all().length, 2);
  users.remove(id);
  assert.equal(users.byId(id), null);
});

test('sessions.find ignores expired', () => {
  const db = freshDb();
  const users = createUsersRepository(db);
  const uid = makeUser(users);
  let t = new Date('2026-01-01T00:00:00Z');
  const sessions = createSessionsRepository(db, { now: () => t });
  const { token, csrfToken } = sessions.create(uid, new Date('2026-01-02T00:00:00Z'));
  assert.equal(sessions.byToken(token).csrf_token, csrfToken);
  assert.equal(sessions.byToken('nope'), null);
  t = new Date('2026-01-03T00:00:00Z');
  assert.equal(sessions.byToken(token), null);
  sessions.sweep();
  assert.equal(db.prepare('SELECT COUNT(*) c FROM sessions').get().c, 0);
});

test('sessions.remove and removeForUser kills all sessions', () => {
  const db = freshDb();
  const uid = makeUser(createUsersRepository(db));
  const now = () => new Date('2026-01-01T00:00:00Z');
  const sessions = createSessionsRepository(db, { now });
  const exp = '2026-02-01T00:00:00.000Z';
  const a = sessions.create(uid, exp);
  const b = sessions.create(uid, exp);
  const c = sessions.create(uid, exp);
  sessions.remove(a.token);
  assert.equal(sessions.byToken(a.token), null);
  sessions.removeForUser(uid);
  assert.equal(sessions.byToken(b.token), null);
  assert.equal(sessions.byToken(c.token), null);
});

test('settings round-trips booleans and strings', () => {
  const settings = createSettingsRepository(freshDb());
  settings.set('override_model', true);
  settings.set('openai_model', 'gpt-6-luna');
  settings.set('override_api_key', false);
  assert.equal(settings.get('override_model'), true);
  assert.equal(settings.get('override_api_key'), false);
  assert.equal(settings.get('openai_model'), 'gpt-6-luna');
  assert.equal(settings.get('missing'), undefined, 'a missing setting is undefined, unlike a stored JSON null');
  settings.set('openai_model', 'gpt-6.2-astra');
  assert.deepEqual(settings.all(), {
    override_model: true,
    openai_model: 'gpt-6.2-astra',
    override_api_key: false,
  });
});

test('jobs and settings stamp times from the injected clock', () => {
  const db = freshDb();
  const at = '2026-03-04T05:06:07.000Z';
  const now = () => new Date(at);
  const uid = makeUser(createUsersRepository(db));
  const jobs = createJobsRepository(db, { now });
  const id = jobs.insert({ userId: uid, sampleType: 'urine' });
  assert.equal(jobs.setRunning(id), true);
  assert.equal(jobs.byId(id).started_at, at);
  assert.equal(jobs.setDone(id, null), true);
  assert.equal(jobs.byId(id).finished_at, at);
  assert.equal(jobs.setFailed(id, 'late'), false, 'a finished job keeps its final state');
  const settings = createSettingsRepository(db, { now });
  settings.set('override_model', true);
  assert.equal(db.prepare("SELECT updated_at FROM settings WHERE key = 'override_model'").get().updated_at, at);
});

test('invites, reset tokens and versions stamp times from the injected clock', () => {
  const db = freshDb();
  const at = '2026-03-04T05:06:07.000Z';
  const now = () => new Date(at);
  const uid = makeUser(createUsersRepository(db));
  const invites = createInvitesRepository(db, { now });
  const expiresAt = '2026-04-01T00:00:00.000Z';
  const used = invites.insert({ token: 'a', role: 'user', createdBy: uid, expiresAt });
  const revoked = invites.insert({ token: 'b', role: 'user', createdBy: uid, expiresAt });
  invites.insert({ token: 'c', role: 'user', createdBy: uid, expiresAt });
  assert.equal(invites.byToken('a').created_at, at);
  assert.equal(invites.markUsed(used, uid), true);
  assert.equal(invites.byToken('a').used_at, at);
  assert.equal(invites.revoke(revoked), true);
  assert.equal(invites.byToken('b').revoked_at, at);
  assert.equal(invites.revokePendingBy(uid), 1);
  assert.equal(invites.byToken('c').revoked_at, at);

  const resetTokens = createResetTokensRepository(db, { now });
  const resetId = resetTokens.insert({ userId: uid, token: 'r', createdBy: null, expiresAt });
  assert.equal(resetTokens.byToken('r').created_at, at);
  assert.equal(resetTokens.markUsed(resetId), true);
  assert.equal(resetTokens.byToken('r').used_at, at);

  const versions = createVersionsRepository(db, { now });
  const version = versions.insert({ block: 'prompt_shared', body: 'x', message: 'm', authorId: uid });
  assert.equal(versions.byVersion('prompt_shared', version).created_at, at);
});

test('users.stats and credits.balances answer in one query each; the ledger names the acting admin', () => {
  const db = freshDb();
  const users = createUsersRepository(db);
  const credits = createCreditsRepository(db);
  const admin = makeUser(users, 'boss@x.co', 'admin');
  const a = makeUser(users, 'a@x.co');
  const b = makeUser(users, 'b@x.co');
  users.setDisabled(b, true);
  assert.deepEqual(users.stats(), { total: 3, byRole: { admin: 1, user: 2 }, disabled: 1 });
  credits.grant({ userId: a, amount: 5, actorId: admin, note: 'hi' });
  credits.grant({ userId: admin, amount: 2 });
  const balances = credits.balances();
  assert.equal(balances.get(a), 5);
  assert.equal(balances.get(admin), 2);
  assert.equal(balances.get(b), undefined);
  assert.equal(credits.ledger(a)[0].actor_name, users.byId(admin).display_name);
  assert.equal(credits.ledger(admin)[0].actor_name, null);
});

test('sessions store only the hash of the token; the cookie value still finds and ends the session', () => {
  const db = freshDb();
  const uid = insertBareUser(db, { email: 'h@x.co' });
  const sessions = createSessionsRepository(db);
  const { token } = sessions.create(uid, later());
  const stored = db.prepare('SELECT token FROM sessions WHERE user_id = ?').get(uid).token;
  assert.notEqual(stored, token);
  assert.equal(stored, hashToken(token));
  assert.equal(sessions.byToken(stored), null, 'the stored hash is not a usable cookie');
  assert.equal(sessions.byToken(token).user_id, uid);
  assert.equal(sessions.remove(token), true);
  assert.equal(sessions.byToken(token), null);
});
