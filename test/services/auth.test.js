import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContext } from '../helpers/context.js';
import { applyPasswordHash } from '../../services/auth.service.js';
import { hashPassword } from '../../lib/password.js';
import { InvalidCredentialsError, ValidationError } from '../../lib/errors.js';
import { ENV_ADMIN_MESSAGE } from '../../domain/env-admin.js';
import { MS_PER_DAY } from '../../lib/time.js';

async function setup({ envAdminEmail } = {}) {
  const clock = { t: new Date('2026-01-01T00:00:00Z') };
  const env = envAdminEmail ? { ADMIN_EMAIL: envAdminEmail, ADMIN_PASSWORD: 'env admin long password' } : {};
  const { db, context } = buildContext({ env, now: () => clock.t });
  const { users, sessions, authService } = context;
  const id = users.insert({
    email: 'a@b.co',
    displayName: 'A',
    passwordHash: await hashPassword('correct-horse'),
    role: 'user',
  });
  return { db, clock, users, sessions, authService, id };
}

test('signIn: success gives session; loadSession returns user and csrf', async () => {
  const { authService, id } = await setup();
  const s = await authService.signIn(' A@B.co ', 'correct-horse');
  assert.equal(s.user.id, id);
  const loaded = authService.loadSession(s.token);
  assert.equal(loaded.user.id, id);
  assert.equal(loaded.csrfToken, s.csrfToken);
  authService.signOut(s.token);
  assert.equal(authService.loadSession(s.token), null);
  assert.equal(authService.loadSession('nope'), null);
});

test('signIn: wrong password and unknown email throw InvalidCredentialsError', async () => {
  const { authService } = await setup();
  await assert.rejects(authService.signIn('a@b.co', 'bad'), InvalidCredentialsError);
  await assert.rejects(authService.signIn('x@b.co', 'bad'), InvalidCredentialsError);
});

test('sessions expire after sessionDays', async () => {
  const { authService, clock } = await setup();
  const s = await authService.signIn('a@b.co', 'correct-horse');
  clock.t = new Date(clock.t.getTime() + 30 * MS_PER_DAY - 1);
  assert.ok(authService.loadSession(s.token));
  clock.t = new Date(clock.t.getTime() + 2);
  assert.equal(authService.loadSession(s.token), null);
});

test('disabled user cannot sign in and existing session stops loading', async () => {
  const { authService, users, id } = await setup();
  const s = await authService.signIn('a@b.co', 'correct-horse');
  users.setDisabled(id, true);
  assert.equal(authService.loadSession(s.token), null);
  await assert.rejects(authService.signIn('a@b.co', 'correct-horse'), InvalidCredentialsError);
});

test('changePassword: wrong current rejected; success ends sessions', async () => {
  const { authService, id } = await setup();
  const s = await authService.signIn('a@b.co', 'correct-horse');
  await assert.rejects(authService.changePassword(id, 'wrong', 'new-password-1'), InvalidCredentialsError);
  assert.ok(authService.loadSession(s.token));
  await assert.rejects(authService.changePassword(id, 'correct-horse', 'short'), ValidationError);
  await authService.changePassword(id, 'correct-horse', 'new-password-1');
  assert.equal(authService.loadSession(s.token), null);
  await assert.rejects(authService.signIn('a@b.co', 'correct-horse'), InvalidCredentialsError);
  await authService.signIn('a@b.co', 'new-password-1');
});

test('changePassword: the .env admin is refused with ENV_ADMIN_MESSAGE, whatever the current password', async () => {
  const { authService, users, id } = await setup({ envAdminEmail: 'a@b.co' });
  const s = await authService.signIn('a@b.co', 'correct-horse');
  const before = users.passwordHashById(id);
  const refused = (e) => e instanceof ValidationError && e.message === ENV_ADMIN_MESSAGE;
  await assert.rejects(authService.changePassword(id, 'correct-horse', 'new-password-1'), refused);
  await assert.rejects(authService.changePassword(id, 'wrong', 'new-password-1'), refused);
  assert.equal(users.passwordHashById(id), before);
  assert.ok(authService.loadSession(s.token), 'sessions are kept');
});

test('setPassword: enforces length, replaces password, ends sessions', async () => {
  const { authService, id } = await setup();
  const s = await authService.signIn('a@b.co', 'correct-horse');
  await assert.rejects(authService.setPassword(id, '123456789'), {
    message: 'Password must be at least 10 characters.',
  });
  await authService.setPassword(id, '1234567890');
  assert.equal(authService.loadSession(s.token), null);
  await authService.signIn('a@b.co', '1234567890');
});

test('applyPasswordHash: stores the hash as given and ends every session of that user only', async () => {
  const { users, sessions, authService, id } = await setup();
  const otherId = users.insert({
    email: 'other@b.co',
    displayName: 'O',
    passwordHash: await hashPassword('other-password'),
    role: 'user',
  });
  const mine = [
    await authService.signIn('a@b.co', 'correct-horse'),
    await authService.signIn('a@b.co', 'correct-horse'),
  ];
  const theirs = await authService.signIn('other@b.co', 'other-password');
  const hash = await hashPassword('brand-new-password');

  applyPasswordHash({ users, sessions }, id, hash);

  assert.equal(users.passwordHashById(id), hash);
  for (const s of mine) assert.equal(authService.loadSession(s.token), null);
  assert.notEqual(authService.loadSession(theirs.token), null);
});

test('authService.applyPasswordHash is the same helper bound to the service repositories', async () => {
  const { users, authService, id } = await setup();
  const s = await authService.signIn('a@b.co', 'correct-horse');
  const hash = await hashPassword('brand-new-password');
  authService.applyPasswordHash(id, hash);
  assert.equal(users.passwordHashById(id), hash);
  assert.equal(authService.loadSession(s.token), null);
});
