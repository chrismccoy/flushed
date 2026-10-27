import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, assertConfig, readEnvFile } from '../../config/index.js';
import { PROJECT_ROOT, SCREENSHOTS_DIR } from '../../config/root.js';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENV_ADMIN } from '../helpers/fixtures.js';

const PROD_ADMIN = { ADMIN_EMAIL: ENV_ADMIN.email, ADMIN_PASSWORD: ENV_ADMIN.password, PUBLIC_URL: 'https://a.test' };

test('defaults', () => {
  const c = loadConfig({});
  assert.equal(c.port, 3000);
  assert.equal(c.host, '127.0.0.1');
  assert.equal(c.session.days, 30);
  assert.equal(c.openai.model, 'gpt-6-luna');
  assert.equal(c.openai.effort, 'medium');
  assert.equal(c.openai.timeoutMs, 120000);
  assert.equal(c.openai.maxRetries, 1);
  assert.equal(c.databasePath, path.join(PROJECT_ROOT, 'data', 'flushed.sqlite'));
  assert.equal(c.maxUploadBytes, 10 * 1024 * 1024);
  assert.deepEqual(c.queue, { maxTotal: 20, maxPerUser: 3, concurrency: 2 });
  assert.deepEqual(c.rateLimit, { publicFormMax: 10, shareMax: 10, analyzeMax: 20, windowMs: 900000 });
  assert.equal(c.isProduction, false);
  assert.equal(c.session.cookieSecure, false);
});

test('unknown model falls back', () => {
  assert.equal(loadConfig({ OPENAI_MODEL: 'gpt-4o' }).openai.model, 'gpt-6-luna');
  assert.equal(loadConfig({ OPENAI_MODEL: 'gpt-6.2-astra' }).openai.model, 'gpt-6.2-astra');
});

test('a retired OPENAI_MODEL maps to its successor and records the old id', () => {
  const renamed = loadConfig({ OPENAI_MODEL: ' gpt-6-astra ' }).openai;
  assert.equal(renamed.model, 'gpt-6.2-astra');
  assert.equal(renamed.modelFromEnv, true);
  assert.equal(renamed.modelRenamedFrom, 'gpt-6-astra');
  assert.equal(loadConfig({ OPENAI_MODEL: 'gpt-6.1-sol' }).openai.model, 'gpt-6.2-sol');
  assert.equal(loadConfig({ OPENAI_MODEL: 'gpt-6.2-sol' }).openai.modelRenamedFrom, null);
  assert.equal(loadConfig({ OPENAI_MODEL: 'gpt-4o' }).openai.modelRenamedFrom, null);
  assert.equal(loadConfig({}).openai.modelRenamedFrom, null);
});

test('production requires secret', () => {
  assert.throws(() => assertConfig(loadConfig({ NODE_ENV: 'production' })), /SESSION_SECRET/);
});

test('production without SETTINGS_ENC_KEY does not throw', () => {
  assert.doesNotThrow(() => assertConfig(loadConfig({ ...PROD_ADMIN, NODE_ENV: 'production', SESSION_SECRET: 's' })));
});

test('production with secret and valid key passes', () => {
  const env = { ...PROD_ADMIN, NODE_ENV: 'production', SESSION_SECRET: 's', SETTINGS_ENC_KEY: 'a'.repeat(64) };
  assert.doesNotThrow(() => assertConfig(loadConfig(env)));
  assert.equal(loadConfig(env).session.cookieSecure, true);
});

test('bad enc key rejected', () => {
  assert.throws(() => assertConfig(loadConfig({ SETTINGS_ENC_KEY: 'short' })), /SETTINGS_ENC_KEY/);
});

test('enc key accepts 64 hex or 32-byte base64', () => {
  const hex = 'ab'.repeat(32);
  const b64 = Buffer.alloc(32, 7).toString('base64');
  assert.doesNotThrow(() => assertConfig(loadConfig({ SETTINGS_ENC_KEY: hex })));
  assert.doesNotThrow(() => assertConfig(loadConfig({ SETTINGS_ENC_KEY: b64 })));
  const b64short = Buffer.alloc(16, 7).toString('base64');
  assert.throws(() => assertConfig(loadConfig({ SETTINGS_ENC_KEY: b64short })), /SETTINGS_ENC_KEY/);
});

test('trustProxy makes cookies secure', () => {
  const c = loadConfig({ TRUST_PROXY: '1' });
  assert.equal(c.trustProxy, 1);
  assert.equal(c.session.cookieSecure, true);
});

test('env overrides and invalid numbers fall back', () => {
  const c = loadConfig({ PORT: '8080', MAX_UPLOAD_MB: '5', QUEUE_CONCURRENCY: 'x', PUBLIC_URL: 'https://a.test/' });
  assert.equal(c.port, 8080);
  assert.equal(c.maxUploadBytes, 5 * 1024 * 1024);
  assert.equal(c.queue.concurrency, 2);
  assert.equal(c.publicUrl, 'https://a.test');
});

test('modelFromEnv is true only for a valid OPENAI_MODEL', () => {
  assert.equal(loadConfig({}).openai.modelFromEnv, false);
  assert.equal(loadConfig({ OPENAI_MODEL: 'gpt-4o' }).openai.modelFromEnv, false);
  assert.equal(loadConfig({ OPENAI_MODEL: 'gpt-6.2-astra' }).openai.modelFromEnv, true);
});

test('TRUST_PROXY 0, false or empty means off: no Secure cookie forced', () => {
  for (const value of ['0', 'false', '', undefined]) {
    const c = loadConfig(value === undefined ? {} : { TRUST_PROXY: value });
    assert.equal(c.trustProxy, false, `TRUST_PROXY=${value}`);
    assert.equal(c.session.cookieSecure, false, `TRUST_PROXY=${value}`);
  }
});

const ADMIN_PW = ENV_ADMIN.password;
const PROD = { NODE_ENV: 'production', SESSION_SECRET: 's', PUBLIC_URL: 'https://a.test' };
const problemMessage = (env) => {
  try {
    assertConfig(loadConfig(env));
    return '';
  } catch (error) {
    return error.message;
  }
};

test('admin env: email lower-cased and trimmed, name defaults to Admin', () => {
  const c = loadConfig({ ADMIN_EMAIL: '  Owner@Example.COM ', ADMIN_PASSWORD: ADMIN_PW });
  assert.deepEqual(c.admin, { email: 'owner@example.com', password: ADMIN_PW, name: 'Admin' });
  assert.equal(
    loadConfig({ ADMIN_EMAIL: 'a@b.co', ADMIN_PASSWORD: ADMIN_PW, ADMIN_NAME: ' Chris ' }).admin.name,
    'Chris',
  );
  assert.equal(loadConfig({ ADMIN_NAME: '' }).admin.name, 'Admin');
});

test('admin env: unset or empty email and password are null', () => {
  assert.deepEqual(loadConfig({}).admin, { email: null, password: null, name: 'Admin' });
  assert.deepEqual(loadConfig({ ADMIN_EMAIL: '', ADMIN_PASSWORD: '' }).admin, {
    email: null,
    password: null,
    name: 'Admin',
  });
  assert.equal(loadConfig({ ADMIN_EMAIL: '   ' }).admin.email, null);
});

test('admin env is optional outside production', () => {
  assert.equal(problemMessage({}), '');
  assert.equal(problemMessage({ ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: ADMIN_PW }), '');
});

test('admin env: only one of ADMIN_EMAIL and ADMIN_PASSWORD set is an error naming both', () => {
  for (const env of [{ ADMIN_EMAIL: 'owner@example.com' }, { ADMIN_PASSWORD: ADMIN_PW }]) {
    const message = problemMessage(env);
    assert.match(message, /ADMIN_EMAIL/);
    assert.match(message, /ADMIN_PASSWORD/);
    assert.doesNotMatch(message, new RegExp(ADMIN_PW));
  }
});

test('admin env: an invalid ADMIN_EMAIL is an error', () => {
  for (const email of ['not-an-email', 'a@b', 'a b@c.de']) {
    assert.match(problemMessage({ ADMIN_EMAIL: email, ADMIN_PASSWORD: ADMIN_PW }), /ADMIN_EMAIL/, email);
  }
});

test('admin env: ADMIN_PASSWORD shorter than 10 characters is an error without the value', () => {
  const message = problemMessage({ ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'short9chr' });
  assert.match(message, /ADMIN_PASSWORD/);
  assert.match(message, /10 characters/);
  assert.doesNotMatch(message, /short9chr/);
  assert.equal(problemMessage({ ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: '0123456789' }), '');
});

test('production requires ADMIN_EMAIL and ADMIN_PASSWORD', () => {
  assert.match(problemMessage(PROD), /ADMIN_EMAIL and ADMIN_PASSWORD must be set in production\./);
  assert.equal(problemMessage({ ...PROD, ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: ADMIN_PW }), '');
});

test('production requires PUBLIC_URL; outside production it stays optional', () => {
  const admin = { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: ADMIN_PW };
  const withoutUrl = { NODE_ENV: 'production', SESSION_SECRET: 's', ...admin };
  assert.match(problemMessage(withoutUrl), /PUBLIC_URL must be set in production/);
  assert.match(problemMessage({ ...withoutUrl, PUBLIC_URL: '' }), /PUBLIC_URL/);
  assert.equal(problemMessage({ ...PROD, ...admin }), '');
  assert.equal(problemMessage(admin), '');
});

test('admin env: a whitespace-only ADMIN_PASSWORD is an error', () => {
  const message = problemMessage({ ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: ' '.repeat(12) });
  assert.match(message, /ADMIN_PASSWORD/);
});

test('OPENAI_MAX_RETRIES accepts 0 and falls back on junk', () => {
  assert.equal(loadConfig({ OPENAI_MAX_RETRIES: '0' }).openai.maxRetries, 0);
  assert.equal(loadConfig({ OPENAI_MAX_RETRIES: '3' }).openai.maxRetries, 3);
  assert.equal(loadConfig({ OPENAI_MAX_RETRIES: '-1' }).openai.maxRetries, 1);
  assert.equal(loadConfig({ OPENAI_MAX_RETRIES: 'abc' }).openai.maxRetries, 1);
  assert.equal(loadConfig({}).openai.maxRetries, 1);
});

test('PORT must be 1 to 65535 and OPENAI_MAX_RETRIES 0 to 10; anything else falls back', () => {
  assert.equal(loadConfig({ PORT: '65535' }).port, 65535);
  assert.equal(loadConfig({ PORT: '1' }).port, 1);
  for (const junk of ['65536', '70000', '99999999999999999999']) {
    assert.equal(loadConfig({ PORT: junk }).port, 3000, junk);
  }
  assert.equal(loadConfig({ OPENAI_MAX_RETRIES: '10' }).openai.maxRetries, 10);
  for (const junk of ['11', '1000', '99999999999999999999']) {
    assert.equal(loadConfig({ OPENAI_MAX_RETRIES: junk }).openai.maxRetries, 1, junk);
  }
});

test('TRASH_RETENTION_DAYS defaults to 30 and accepts only an integer from 1 to 3650', () => {
  assert.equal(loadConfig({}).trash.retentionDays, 30);
  assert.equal(loadConfig({ TRASH_RETENTION_DAYS: '7' }).trash.retentionDays, 7);
  assert.equal(loadConfig({ TRASH_RETENTION_DAYS: ' 90 ' }).trash.retentionDays, 90);
  assert.equal(loadConfig({ TRASH_RETENTION_DAYS: '1' }).trash.retentionDays, 1);
  assert.equal(loadConfig({ TRASH_RETENTION_DAYS: '3650' }).trash.retentionDays, 3650);
  for (const junk of ['', '0', '-3', '1.5', '7days', 'abc', '1e3', '3651', '99999999999999999999']) {
    assert.equal(loadConfig({ TRASH_RETENTION_DAYS: junk }).trash.retentionDays, 30, junk);
  }
  assert.ok(Object.isFrozen(loadConfig({}).trash));
});

test('numeric settings accept only plain integers: "3000abc" or "1.5" fall back instead of being cut', () => {
  for (const junk of ['3000abc', '1.5', '-1', '0', '1e3']) {
    assert.equal(loadConfig({ PORT: junk }).port, 3000, junk);
    assert.equal(loadConfig({ QUEUE_CONCURRENCY: junk }).queue.concurrency, 2, junk);
  }
  assert.equal(loadConfig({ PORT: ' 8080 ' }).port, 8080);
});

test('MAX_UPLOAD_MB, RATE_LIMIT_WINDOW_MS and QUEUE_CONCURRENCY have upper bounds; larger values fall back', () => {
  const MIB = 1024 * 1024;
  assert.equal(loadConfig({ MAX_UPLOAD_MB: '50' }).maxUploadBytes, 50 * MIB);
  assert.equal(loadConfig({ RATE_LIMIT_WINDOW_MS: '86400000' }).rateLimit.windowMs, 86_400_000);
  assert.equal(loadConfig({ QUEUE_CONCURRENCY: '16' }).queue.concurrency, 16);
  for (const junk of ['51', '100000', '99999999999999999999']) {
    assert.equal(loadConfig({ MAX_UPLOAD_MB: junk }).maxUploadBytes, 10 * MIB, junk);
  }
  for (const junk of ['86400001', '99999999999999999999']) {
    assert.equal(loadConfig({ RATE_LIMIT_WINDOW_MS: junk }).rateLimit.windowMs, 900_000, junk);
  }
  for (const junk of ['17', '1000', '99999999999999999999']) {
    assert.equal(loadConfig({ QUEUE_CONCURRENCY: junk }).queue.concurrency, 2, junk);
  }
});

test('SESSION_DAYS accepts 1 to 3650 and falls back to 30 otherwise', () => {
  assert.equal(loadConfig({ SESSION_DAYS: '3650' }).session.days, 3650);
  for (const junk of ['3651', '99999999999999999999', '0', '7days']) {
    assert.equal(loadConfig({ SESSION_DAYS: junk }).session.days, 30, junk);
  }
});

test('SETTINGS_ENC_KEY is parsed once into a 32-byte Buffer (or null) on config.secretsKey', () => {
  const hex = 'ab'.repeat(32);
  const config = loadConfig({ SETTINGS_ENC_KEY: hex });
  assert.ok(Buffer.isBuffer(config.secretsKey));
  assert.equal(config.secretsKey.toString('hex'), hex);
  assert.doesNotThrow(() => assertConfig(config));
  assert.equal(loadConfig({}).secretsKey, null);
  assert.doesNotThrow(() => assertConfig(loadConfig({ SETTINGS_ENC_KEY: '   ' })), 'a blank key counts as unset');
  const bad = loadConfig({ SETTINGS_ENC_KEY: 'short' });
  assert.equal(bad.secretsKey, null);
  assert.throws(() => assertConfig(bad), /SETTINGS_ENC_KEY must be 32 bytes/);
  assert.deepEqual(bad.loadProblems, ['SETTINGS_ENC_KEY must be 32 bytes, given as 64 hex chars or base64.']);
  assert.deepEqual(config.loadProblems, []);
  for (const loaded of [config, bad]) {
    assert.deepEqual(
      Object.keys(loaded).filter((key) => /invalid/i.test(key)),
      [],
      'no validation flag in the runtime config',
    );
  }
  assert.ok(Object.isFrozen(config), 'config is still frozen with a Buffer inside');
});

test('DATABASE_PATH is resolved from the project folder, not the working directory', () => {
  assert.equal(
    loadConfig({ DATABASE_PATH: './data/x.sqlite' }).databasePath,
    path.join(PROJECT_ROOT, 'data', 'x.sqlite'),
  );
  assert.equal(loadConfig({ DATABASE_PATH: '/srv/db.sqlite' }).databasePath, '/srv/db.sqlite');
  assert.equal(loadConfig({ DATABASE_PATH: ':memory:' }).databasePath, ':memory:');
  assert.equal(loadConfig({ DATABASE_PATH: 'file:x.db' }).databasePath, path.join(PROJECT_ROOT, 'file:x.db'));
  assert.equal(PROJECT_ROOT, path.resolve(fileURLToPath(new URL('../../', import.meta.url))));
  assert.equal(SCREENSHOTS_DIR, path.join(PROJECT_ROOT, 'public', 'screenshots'));
});

test('RATE_LIMIT_PUBLIC_FORM_MAX sets the public-form limit; RATE_LIMIT_LOGIN_MAX is an alias it overrides', () => {
  assert.equal(loadConfig({ RATE_LIMIT_PUBLIC_FORM_MAX: '7' }).rateLimit.publicFormMax, 7);
  assert.equal(loadConfig({ RATE_LIMIT_LOGIN_MAX: '4' }).rateLimit.publicFormMax, 4);
  assert.equal(loadConfig({ RATE_LIMIT_PUBLIC_FORM_MAX: '7', RATE_LIMIT_LOGIN_MAX: '4' }).rateLimit.publicFormMax, 7);
  assert.equal(loadConfig({ RATE_LIMIT_PUBLIC_FORM_MAX: '', RATE_LIMIT_LOGIN_MAX: '4' }).rateLimit.publicFormMax, 4);
  assert.equal(loadConfig({}).rateLimit.publicFormMax, 10);
});

test('RATE_LIMIT_SHARE_MAX sets the share page limit; it defaults to the public-form limit', () => {
  assert.equal(loadConfig({ RATE_LIMIT_SHARE_MAX: '50' }).rateLimit.shareMax, 50);
  assert.equal(loadConfig({ RATE_LIMIT_SHARE_MAX: '50' }).rateLimit.publicFormMax, 10);
  assert.equal(loadConfig({ RATE_LIMIT_PUBLIC_FORM_MAX: '7' }).rateLimit.shareMax, 7);
  assert.equal(loadConfig({ RATE_LIMIT_LOGIN_MAX: '4' }).rateLimit.shareMax, 4);
  assert.equal(loadConfig({ RATE_LIMIT_PUBLIC_FORM_MAX: '7', RATE_LIMIT_SHARE_MAX: 'x' }).rateLimit.shareMax, 7);
  assert.equal(loadConfig({}).rateLimit.shareMax, 10);
});

test('readEnvFile parses a .env file without touching process.env, and a missing file is empty', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-env-'));
  try {
    const file = path.join(dir, '.env');
    fs.writeFileSync(file, '# comment\nFLUSHED_TEST_ONLY_VAR=from-file\nPORT="4100"\n');
    assert.deepEqual(readEnvFile(file), { FLUSHED_TEST_ONLY_VAR: 'from-file', PORT: '4100' });
    assert.equal(process.env.FLUSHED_TEST_ONLY_VAR, undefined);
    assert.deepEqual(readEnvFile(path.join(dir, 'missing.env')), {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const KNOWN_ENV_FILE = 'PORT=4111\nFLUSHED_TEST_ONLY_VAR=from-file\n';

test('loadConfig() reads .env and leaves process.env unchanged; real variables win; the skip flag ignores the file; a given map reads it only with envFile', () => {
  const script = [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    "const envFile = path.join(process.cwd(), '.env');",
    'const read = fs.readFileSync;',
    'fs.readFileSync = (file, ...rest) =>',
    `  path.resolve(String(file)) === envFile ? ${JSON.stringify(KNOWN_ENV_FILE)} : read(file, ...rest);`,
    "const { loadConfig } = await import('./config/index.js');",
    'const before = JSON.stringify(process.env);',
    'const config = loadConfig();',
    'const skipped = loadConfig({ ...process.env });',
    'const explicit = loadConfig({}, { envFile: true });',
    'console.log(JSON.stringify({ unchanged: JSON.stringify(process.env) === before, port: config.port, skippedPort: skipped.port, explicitPort: explicit.port }));',
  ].join('\n');
  const run = (extra) => {
    const env = { ...process.env, ...extra };
    for (const name of ['PORT', 'FLUSHED_SKIP_ENV_FILE']) if (!(name in extra)) delete env[name];
    return JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        cwd: PROJECT_ROOT,
        env,
        encoding: 'utf8',
      }),
    );
  };
  const fromFile = run({});
  assert.equal(fromFile.port, 4111, 'the .env file is read when the variable is not set');
  assert.equal(fromFile.unchanged, true, 'process.env is not modified by the .env file');
  assert.equal(fromFile.skippedPort, 3000, 'a map passed in is used alone');
  assert.equal(fromFile.explicitPort, 4111, 'envFile: true reads the file under a map passed in');
  const withFile = run({ PORT: '4321' });
  assert.equal(withFile.unchanged, true, 'process.env is not modified by the .env file');
  assert.equal(withFile.port, 4321, 'a real environment variable wins over the file');
  const skipped = run({ PORT: '4322', FLUSHED_SKIP_ENV_FILE: '1' });
  assert.deepEqual(skipped, { unchanged: true, port: 4322, skippedPort: 4322, explicitPort: 4111 });
});

test('ITEMS_PER_PAGE defaults to 25 and accepts only a whole number from 5 to 100', () => {
  assert.equal(loadConfig({}).itemsPerPage, 25);
  assert.equal(loadConfig({ ITEMS_PER_PAGE: '5' }).itemsPerPage, 5);
  assert.equal(loadConfig({ ITEMS_PER_PAGE: ' 100 ' }).itemsPerPage, 100);
  assert.equal(loadConfig({ ITEMS_PER_PAGE: '40' }).itemsPerPage, 40);
  for (const junk of ['', '4', '0', '101', '25.5', '30rows', 'abc', '-10']) {
    assert.equal(loadConfig({ ITEMS_PER_PAGE: junk }).itemsPerPage, 25, junk);
  }
});
