import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENV_ADMIN_MESSAGE, assertNotEnvAdmin, isEnvAdmin } from '../../domain/env-admin.js';
import { ValidationError } from '../../lib/errors.js';

test('isEnvAdmin matches only a configured email exactly', () => {
  assert.equal(isEnvAdmin('owner@example.com', { email: 'owner@example.com' }), true);
  assert.equal(isEnvAdmin('owner@example.com', { email: 'other@example.com' }), false);
  assert.equal(isEnvAdmin(null, { email: 'owner@example.com' }), false);
  assert.equal(isEnvAdmin('owner@example.com', null), false);
});

test('assertNotEnvAdmin refuses the env admin with ENV_ADMIN_MESSAGE and allows anyone else', () => {
  assert.throws(
    () => assertNotEnvAdmin('owner@example.com', { email: 'owner@example.com' }),
    (error) => error instanceof ValidationError && error.publicMessage === ENV_ADMIN_MESSAGE,
  );
  assert.doesNotThrow(() => assertNotEnvAdmin('owner@example.com', { email: 'other@example.com' }));
  assert.doesNotThrow(() => assertNotEnvAdmin(null, { email: 'owner@example.com' }));
});
