import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, startServer } from '../server.js';
import { createPreTokens } from '../routes/csrf.js';
import { MS_PER_HOUR } from '../lib/time.js';
import { createAppContext } from '../app/context.js';
import { createJobsRepository } from '../db/jobs.repository.js';
import { openDatabase } from '../db/database.js';
import { migrate } from '../db/migrations.js';
import { insertUser, testConfig } from './helpers/context.js';
import { silentLogger } from './helpers/constants.js';
import { insertAnalysis, ENV_ADMIN, insertBareUser, mockIntervals, recordingLogger } from './helpers/fixtures.js';

async function withServer({ env = {}, seed, ...start }, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-serve-'));
  const file = path.join(dir, 'app.sqlite');
  try {
    if (seed) {
      const db = openDatabase(file);
      try {
        migrate(db);
        seed(db);
      } finally {
        db.close();
      }
    }
    const config = testConfig({ DATABASE_PATH: file, ...env });
    const { server, context } = await startServer({ config, logger: silentLogger, port: 0, ...start });
    try {
      await fn({ server, context, dir });
    } finally {
      if (server.listening) await new Promise((resolve) => server.close(resolve));
      context.db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('startServer migrates, recovers unfinished jobs before listening, and serves', async () => {
  let jobId;
  const { logger, warn: warnings } = recordingLogger();
  await withServer(
    {
      env: { PORT: '1', HOST: '127.0.0.1' },
      seed: (db) => {
        const userId = insertBareUser(db, { email: 'a@example.com', role: 'admin' });
        jobId = createJobsRepository(db).insert({ userId, sampleType: 'urine' });
      },
      logger,
    },
    async ({ server, context }) => {
      assert.equal(context.jobs.byId(jobId).status, 'failed');
      assert.deepEqual(warnings, [['failed jobs interrupted by restart', { count: 1 }]]);
      const { port } = server.address();
      const res = await fetch(`http://127.0.0.1:${port}/login`);
      assert.equal(res.status, 200);
    },
  );
});

function openHandlesOn(file) {
  return fs.readdirSync('/proc/self/fd').filter((fd) => {
    try {
      return fs.readlinkSync(`/proc/self/fd/${fd}`) === file;
    } catch {
      return false;
    }
  }).length;
}

test(
  'startServer rejects when the port is taken and closes the database it opened',
  { skip: process.platform !== 'linux' && 'needs /proc/self/fd' },
  async () => {
    await withServer({}, async ({ server, dir }) => {
      const file = path.join(dir, 'b.sqlite');
      const { port } = server.address();
      await assert.rejects(
        startServer({ config: testConfig({ DATABASE_PATH: file }), logger: silentLogger, port }),
        /EADDRINUSE/,
      );
      assert.equal(openHandlesOn(file), 0);
    });
  },
);

test('boot syncs the env admin after migrating, before listening, and logs without the password', async () => {
  const { password } = ENV_ADMIN;
  const { logger, info: infos } = recordingLogger();
  await withServer(
    { env: { ADMIN_EMAIL: 'Owner@Example.com', ADMIN_PASSWORD: password }, logger },
    async ({ context }) => {
      const row = context.users.byEmail(ENV_ADMIN.email);
      assert.equal(row.role, 'admin');
      assert.ok(infos.some(([message]) => /env admin created/.test(message)));
      assert.doesNotMatch(JSON.stringify(infos), new RegExp(password));
    },
  );
});

test('startServer runs the hourly purge timer and clears it and closes the database when the server closes', async (t) => {
  let now = new Date('2026-10-27T00:00:00.000Z');
  mockIntervals(t);
  const { logger, error: errors } = recordingLogger();
  await withServer(
    { env: { TRASH_RETENTION_DAYS: '5' }, housekeepingIntervalMs: 10, now: () => now, logger },
    async ({ server, context }) => {
      const user = await insertUser(context);
      const a = insertAnalysis(context, user.id);
      const b = insertAnalysis(context, user.id);
      context.analyses.trashOwned(a, user.id, new Date('2026-10-01T00:00:00.000Z'));
      context.analyses.trashOwned(b, user.id, new Date('2026-10-25T00:00:00.000Z'));
      mock.timers.tick(10);
      assert.equal(context.analyses.byIdIncludingTrashed(a), null, 'purged by the timer');
      assert.ok(context.analyses.byIdIncludingTrashed(b));
      await new Promise((resolve) => server.close(resolve));
      assert.equal(context.db.open, false, 'database closed on close');
      now = new Date('2027-01-01T00:00:00.000Z');
      mock.timers.tick(50);
      assert.deepEqual(errors, [], 'timer cleared on close: no purge ran against the closed database');
    },
  );
});

test('startServer purges expired trash at boot, before listening', async () => {
  let old;
  let live;
  const { logger, info: infos } = recordingLogger();
  await withServer(
    {
      seed: (db) => {
        const userId = insertBareUser(db, { email: 'a@example.com' });
        const seedContext = createAppContext({ config: testConfig(), db, logger: silentLogger });
        old = insertAnalysis(seedContext, userId);
        live = insertAnalysis(seedContext, userId);
        seedContext.analyses.trashOwned(old, userId, new Date('2026-01-01T00:00:00.000Z'));
      },
      logger,
      now: () => new Date('2026-10-27T00:00:00.000Z'),
    },
    async ({ context }) => {
      assert.equal(context.analyses.byIdIncludingTrashed(old), null);
      assert.ok(context.analyses.byId(live));
      const purgeIndex = infos.findIndex(([message]) => message === 'purged expired results from trash');
      const listenIndex = infos.findIndex(([message]) => /listening/.test(message));
      assert.ok(purgeIndex >= 0 && purgeIndex < listenIndex, 'purge is logged before listening');
      assert.deepEqual(infos[purgeIndex][1], { count: 1 });
    },
  );
});

test('startServer gives its clock to the app context, so repositories stamp the same time as the purges', async () => {
  const fixed = new Date('2026-10-27T00:00:00.000Z');
  await withServer({ now: () => fixed }, async ({ context }) => {
    context.settings.set('items_per_page', 20);
    const { updated_at: stamped } = context.db
      .prepare('SELECT updated_at FROM settings WHERE key = ?')
      .get('items_per_page');
    assert.equal(stamped, fixed.toISOString());
  });
});

async function preCookieFrom(server) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/login`);
  const match = /(?:^|,\s*)pre=([^;]+)/.exec(res.headers.get('set-cookie') ?? '');
  assert.ok(match, 'the sign-in page sets the anonymous pre cookie');
  return match[1];
}

test('without SESSION_SECRET the context resolves one random secret, and CSRF signs with it', async () => {
  await withServer({ env: { SESSION_SECRET: '' } }, async ({ server, context }) => {
    assert.match(context.secret, /^[0-9a-f]{64}$/);
    assert.ok(createPreTokens(context.secret).read(await preCookieFrom(server)));
  });
});

test('without SESSION_SECRET the context warns once that share links reset on restart; with it, no warning', () => {
  const db = openDatabase(':memory:');
  migrate(db);
  try {
    const unset = recordingLogger();
    createAppContext({ config: testConfig({ SESSION_SECRET: '' }), db, logger: unset.logger });
    assert.equal(unset.warn.length, 1);
    assert.match(unset.warn[0][0], /SESSION_SECRET is not set/);
    assert.match(unset.warn[0][0], /share links/);

    const set = recordingLogger();
    createAppContext({ config: testConfig(), db, logger: set.logger });
    createAppContext({ config: testConfig({ SESSION_SECRET: '' }), db, logger: set.logger, secret: 'given' });
    assert.deepEqual(set.warn, []);
  } finally {
    db.close();
  }
});

test('a retired OPENAI_MODEL makes the context warn once with the old and new id; a current one does not', () => {
  const db = openDatabase(':memory:');
  migrate(db);
  try {
    const renamed = recordingLogger();
    createAppContext({ config: testConfig({ OPENAI_MODEL: 'gpt-6-astra' }), db, logger: renamed.logger });
    assert.equal(renamed.warn.length, 1);
    assert.match(renamed.warn[0][0], /OPENAI_MODEL gpt-6-astra was renamed; using gpt-6\.2-astra\. Update \.env\./);

    const current = recordingLogger();
    createAppContext({ config: testConfig({ OPENAI_MODEL: 'gpt-6.2-astra' }), db, logger: current.logger });
    assert.deepEqual(current.warn, []);
  } finally {
    db.close();
  }
});

test('createApp signs CSRF tokens with context.secret, not SESSION_SECRET', async () => {
  const db = openDatabase(':memory:');
  migrate(db);
  const context = createAppContext({ config: testConfig(), db, logger: silentLogger, secret: 'context-secret' });
  const server = await new Promise((resolve) => {
    const s = createApp(context).listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const cookie = await preCookieFrom(server);
    assert.ok(createPreTokens('context-secret').read(cookie));
    assert.equal(createPreTokens('test-session-secret').read(cookie), null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

test('the anonymous CSRF cookie follows the context clock', async () => {
  const db = openDatabase(':memory:');
  migrate(db);
  const clock = new Date('2030-05-06T07:08:09.000Z');
  const context = createAppContext({ config: testConfig(), db, logger: silentLogger, now: () => clock });
  const server = await new Promise((resolve) => {
    const s = createApp(context).listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const cookie = await preCookieFrom(server);
    assert.equal(cookie.split('.')[1], String(clock.getTime() + 2 * MS_PER_HOUR), 'expiry from the injected clock');
    assert.ok(createPreTokens(context.secret, () => clock).read(cookie));
    const later = new Date(clock.getTime() + 2 * MS_PER_HOUR + 1);
    assert.equal(createPreTokens(context.secret, () => later).read(cookie), null, 'expired two hours on');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

test('running server.js with an invalid config exits 1 with one JSON error line carrying the stack', () => {
  const env = { ...process.env, FLUSHED_SKIP_ENV_FILE: '1', NODE_ENV: 'production', SESSION_SECRET: '' };
  for (const name of ['PUBLIC_URL', 'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'DATABASE_PATH']) delete env[name];
  const serverFile = fileURLToPath(new URL('../server.js', import.meta.url));
  const child = spawnSync(process.execPath, [serverFile], { env, encoding: 'utf8', timeout: 20_000 });
  assert.equal(child.status, 1);
  const lines = child.stderr.trim().split('\n');
  assert.equal(lines.length, 1, 'one JSON line on stderr');
  const line = JSON.parse(lines[0]);
  assert.equal(line.level, 'error');
  assert.equal(line.message, 'startup failed');
  assert.match(line.error, /^Invalid configuration:/);
  assert.match(line.stack, /assertConfig/);
});
