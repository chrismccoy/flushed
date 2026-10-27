import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as serverModule from '../../server.js';
import { refundOrphanedFrontReserves, runBootTasks } from '../../app/boot-tasks.js';
import { syncEnvAdmin } from '../../app/env-admin-sync.js';
import { buildContext, insertUser, testConfig } from '../helpers/context.js';
import { silentLogger } from '../helpers/constants.js';
import { ENV_ADMIN, legacyResetLink, recordingLogger } from '../helpers/fixtures.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const E2E_PORT = 3440;

function envAdminSetup() {
  const { context, config } = buildContext({
    env: { ADMIN_EMAIL: ENV_ADMIN.email, ADMIN_PASSWORD: ENV_ADMIN.password },
  });
  const deps = (overrides = {}) => ({
    config,
    db: context.db,
    users: context.users,
    sessions: context.sessions,
    resetTokens: context.resetTokens,
    logger: silentLogger,
    ...overrides,
  });
  return { context, config, deps };
}

test('#15 a failing env admin write leaves the account untouched (one transaction)', async () => {
  const { context, deps } = envAdminSetup();
  const existing = await insertUser(context, { email: ENV_ADMIN.email, password: 'some other password' });
  context.users.setDisabled(existing.id, true);
  const token = legacyResetLink(context, existing.id);
  const hashBefore = context.users.passwordHashById(existing.id);
  const users = {
    ...context.users,
    setPassword() {
      throw new Error('disk I/O error');
    },
  };
  await assert.rejects(syncEnvAdmin(deps({ users })), /disk I\/O error/);
  const row = context.users.byId(existing.id);
  assert.equal(row.role, 'user', 'the promotion is rolled back');
  assert.equal(row.disabled, 1, 'the re-enable is rolled back');
  assert.ok(context.resetTokens.byToken(token), 'the reset link delete is rolled back');
  assert.equal(context.users.passwordHashById(existing.id), hashBefore);
});

test("#15 an unchanged ADMIN_PASSWORD keeps the env admin's unused reset links; a changed one removes them", async () => {
  const { context, config, deps } = envAdminSetup();
  const existing = await insertUser(context, { email: ENV_ADMIN.email, password: ENV_ADMIN.password, role: 'admin' });
  const token = legacyResetLink(context, existing.id);
  assert.equal(await syncEnvAdmin(deps()), 'unchanged');
  assert.ok(context.resetTokens.byToken(token), 'kept when nothing changed');
  const next = { ...config, admin: { ...config.admin, password: 'a brand new password' } };
  assert.equal(await syncEnvAdmin(deps({ config: next })), 'password updated');
  assert.equal(context.resetTokens.byToken(token), null, 'removed when the password changed');
});

test('#16 orphaned front-page refunds are all-or-nothing', async () => {
  const { context } = buildContext();
  const user = await insertUser(context, { credits: 2 });
  context.analysisService.reserve(user);
  context.analysisService.reserve(user);
  assert.equal(context.credits.balance(user.id), 0);
  let calls = 0;
  const credits = {
    ...context.credits,
    refund(userId, entryId) {
      calls += 1;
      if (calls === 2) throw new Error('database is locked');
      return context.credits.refund(userId, entryId);
    },
  };
  assert.throws(() => refundOrphanedFrontReserves({ db: context.db, credits, logger: silentLogger }), /locked/);
  assert.equal(context.credits.balance(user.id), 0, 'the first refund is rolled back');
  assert.equal(refundOrphanedFrontReserves({ db: context.db, credits: context.credits, logger: silentLogger }), 2);
  assert.equal(context.credits.balance(user.id), 2);
});

test('#16 boot-tasks documents that one server process per database is supported', () => {
  const source = fs.readFileSync(path.join(ROOT, 'app/boot-tasks.js'), 'utf8');
  const header = source.slice(0, source.indexOf('*/'));
  assert.match(header.replace(/\s*\*\s*/g, ' '), /single server process per database/);
});

test('#16 a failing purge at boot is logged and startup continues', async () => {
  const { logger, error: errors } = recordingLogger();
  const { context } = buildContext({
    env: { ADMIN_EMAIL: ENV_ADMIN.email, ADMIN_PASSWORD: ENV_ADMIN.password },
    logger,
  });
  const shares = {
    ...context.shares,
    purgeViewsBefore() {
      throw new Error('database is locked');
    },
  };
  await runBootTasks({ ...context, shares });
  assert.deepEqual(errors, [['share view purge failed', { error: 'database is locked' }]]);
  assert.equal(context.users.byEmail(ENV_ADMIN.email).role, 'admin', 'the later boot tasks still run');
});

test('#26 closing the server from startServer closes its database', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-close-'));
  try {
    const config = testConfig({ DATABASE_PATH: path.join(dir, 'app.sqlite') });
    const { server, context } = await serverModule.startServer({ config, logger: silentLogger, port: 0 });
    assert.equal(context.db.open, true);
    await new Promise((resolve) => server.close(resolve));
    assert.equal(context.db.open, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#26 SIGTERM closes the server and the database, then exits 0; a second signal exits 1', async () => {
  assert.equal(typeof serverModule.handleShutdownSignals, 'function', 'server.js exports handleShutdownSignals');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-signal-'));
  try {
    const config = testConfig({ DATABASE_PATH: path.join(dir, 'app.sqlite') });
    const { server, context } = await serverModule.startServer({ config, logger: silentLogger, port: 0 });
    const signals = new EventEmitter();
    const exited = new Promise((resolve) => {
      serverModule.handleShutdownSignals(server, { logger: silentLogger, exit: resolve, signals });
    });
    signals.emit('SIGTERM', 'SIGTERM');
    assert.equal(await exited, 0);
    assert.equal(server.listening, false);
    assert.equal(context.db.open, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const stuck = { close() {} };
  const codes = [];
  const signals = new EventEmitter();
  serverModule.handleShutdownSignals(stuck, { logger: silentLogger, exit: (code) => codes.push(code), signals });
  signals.emit('SIGINT', 'SIGINT');
  assert.deepEqual(codes, []);
  signals.emit('SIGTERM', 'SIGTERM');
  assert.deepEqual(codes, [1]);
});

test('#26 node server.js exits 0 on SIGTERM after logging the shutdown', { timeout: 30_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-sigterm-'));
  const env = {
    ...process.env,
    FLUSHED_SKIP_ENV_FILE: '1',
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret',
    DATABASE_PATH: path.join(dir, 'app.sqlite'),
    PORT: String(E2E_PORT),
    HOST: '127.0.0.1',
  };
  try {
    const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const listening = new Promise((resolve, reject) => {
      const onData = (chunk) => {
        output += chunk;
        if (/listening on/.test(output)) resolve();
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.on('exit', () => reject(new Error(`exited before listening: ${output}`)));
    });
    const exit = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
    await listening;
    assert.equal((await fetch(`http://127.0.0.1:${E2E_PORT}/login`)).status, 200);
    child.kill('SIGTERM');
    const result = await Promise.race([
      exit,
      new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 10_000)),
    ]);
    if (result.timedOut) child.kill('SIGKILL');
    assert.deepEqual(result, { code: 0, signal: null });
    assert.match(output, /shutting down/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#33 OPENAI_MODEL, OPENAI_REASONING_EFFORT and TRUST_PROXY are trimmed before matching', () => {
  const config = testConfig({ OPENAI_MODEL: ' gpt-6.2-sol ', OPENAI_REASONING_EFFORT: 'high\t', TRUST_PROXY: ' 1 ' });
  assert.equal(config.openai.model, 'gpt-6.2-sol');
  assert.equal(config.openai.modelFromEnv, true);
  assert.equal(config.openai.effort, 'high');
  assert.equal(config.trustProxy, 1);
  assert.equal(testConfig({ TRUST_PROXY: ' true ' }).trustProxy, true);
  assert.equal(testConfig({ TRUST_PROXY: ' false ' }).trustProxy, false);
  assert.equal(testConfig({ TRUST_PROXY: '   ' }).trustProxy, false);
  assert.equal(testConfig({ TRUST_PROXY: ' 10.0.0.0/8 ' }).trustProxy, '10.0.0.0/8');
});
