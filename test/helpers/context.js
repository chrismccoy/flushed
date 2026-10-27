import { loadConfig } from '../../config/index.js';
import { createAppContext } from '../../app/context.js';
import { hashPassword } from '../../lib/password.js';
import { freshDb } from './db.js';
import { TEST_PASSWORD, silentLogger } from './constants.js';

export function testConfig(env = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret',
    OPENAI_API_KEY: 'sk-test',
    OPENAI_MAX_RETRIES: '0',
    ...env,
  });
}

export function buildContext({
  env = {},
  stubUrl,
  makeClient,
  logger = silentLogger,
  db = freshDb(),
  queue,
  now,
  secret,
} = {}) {
  const base = testConfig(stubUrl ? { OPENAI_BASE_URL: `${stubUrl}/v1`, ...env } : env);
  const config = queue ? { ...base, queue: { ...base.queue, ...queue } } : base;
  const context = createAppContext({ config, db, logger, makeClient, now, secret });
  return { db, config, context };
}

let counter = 0;

export async function insertUser(
  context,
  { email, password = TEST_PASSWORD, role = 'user', credits = 0, displayName } = {},
) {
  counter += 1;
  const address = email ?? `user${counter}@example.com`;
  const id = context.users.insert({
    email: address,
    displayName: displayName ?? address.split('@')[0],
    passwordHash: await hashPassword(password),
    role,
  });
  if (credits > 0) context.credits.grant({ userId: id, amount: credits });
  return context.users.byId(id);
}
