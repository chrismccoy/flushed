import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freshDb } from '../helpers/db.js';
import { startStubOpenAI } from '../helpers/stub-openai.js';
import { makeJpeg } from '../helpers/images.js';
import { buildContext } from '../helpers/context.js';
import { silentLogger } from '../helpers/constants.js';
import { insertBareUser, validResult } from '../helpers/fixtures.js';
import { ProviderError, ValidationError } from '../../lib/errors.js';
import { ENV_ADMIN_MESSAGE } from '../../domain/env-admin.js';
import { openDatabase } from '../../db/database.js';
import { migrate } from '../../db/migrations.js';
import { createCreditsRepository } from '../../db/credits.repository.js';
import { createVersionsRepository } from '../../db/versions.repository.js';

const CANCELLED = 'Cancelled because the account is no longer active.';

let stub;
let jpeg;
before(async () => {
  stub = await startStubOpenAI();
  jpeg = await makeJpeg();
});
after(() => stub.close());

function build(db, { queue = {}, logger = silentLogger, env = {} } = {}) {
  const { context } = buildContext({ db, stubUrl: stub.url, queue, logger, env });
  const makeUser = (email, role = 'user') => context.users.byId(insertBareUser(db, { email, role }));
  return { ...context, makeUser };
}

async function waitFor(check, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 10));
  }
}

let fx;
beforeEach(() => {
  stub.reset();
  fx = build(freshDb());
});

test('#7 enable refuses the env admin', () => {
  fx = build(freshDb(), { env: { ADMIN_EMAIL: 'owner@x.com', ADMIN_PASSWORD: 'owner long password' } });
  const owner = fx.makeUser('owner@x.com', 'admin');
  fx.users.setDisabled(owner.id, true);
  assert.throws(
    () => fx.usersService.enable(owner.id),
    (e) => e instanceof ValidationError && e.message === ENV_ADMIN_MESSAGE,
  );
  assert.equal(fx.users.byId(owner.id).disabled, 1);
});

test('#10 a worker error after the job started fails and refunds the job instead of leaving it running', async () => {
  stub.respondWith(() => ({ status: 500, json: { error: { message: 'boom', type: 'server_error' } } }));
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const setFailed = fx.jobs.setFailed;
  let calls = 0;
  fx.jobs.setFailed = (...args) => {
    calls += 1;
    if (calls === 1) throw new Error('disk hiccup');
    return setFailed(...args);
  };
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  await fx.queueService.idle();
  assert.equal(fx.jobs.byId(id).status, 'failed');
  assert.equal(fx.credits.balance(u.id), 1);
  assert.equal(fx.credits.ledger(u.id).filter((e) => e.reason === 'refund').length, 1);
});

test('#11 a job that stops being pending before it is marked running is not run', async () => {
  const admin = fx.makeUser('admin@x.com', 'admin');
  fx.jobs.setRunning = () => false;
  fx.queueService.enqueue({ user: admin, sampleType: 'urine', jpeg });
  await fx.queueService.idle();
  assert.equal(stub.requests.length, 0);
  assert.equal(fx.analyses.all({}).length, 0);
  assert.equal(fx.queueService.size(), 0);
});

test('#12 recovery finishes an admin job whose analysis was saved before a crash', async () => {
  const admin = fx.makeUser('admin@x.com', 'admin');
  const realRun = fx.analysisService.run;
  fx.analysisService.run = async (input) => {
    await realRun(input);
    return new Promise(() => {});
  };
  const id = fx.queueService.enqueue({ user: admin, sampleType: 'urine', jpeg });
  await waitFor(() => fx.analyses.all({}).length === 1);
  const analysisId = fx.analyses.all({})[0].id;

  const restarted = build(fx.db);
  assert.equal(restarted.queueService.recover(), 0);
  const job = restarted.jobs.byId(id);
  assert.equal(job.status, 'done');
  assert.equal(job.analysis_id, analysisId);
});

test('#12 restart message mentions a refund only when one happened', () => {
  fx = build(freshDb(), { queue: { concurrency: 0 } });
  const u = fx.makeUser('a@x.com');
  const admin = fx.makeUser('admin@x.com', 'admin');
  fx.credits.grant({ userId: u.id, amount: 1 });
  const paid = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  const free = fx.queueService.enqueue({ user: admin, sampleType: 'urine', jpeg });
  const restarted = build(fx.db);
  assert.equal(restarted.queueService.recover(), 2);
  assert.equal(restarted.jobs.byId(paid).error, 'Interrupted by restart; credit refunded.');
  assert.equal(restarted.jobs.byId(free).error, 'Interrupted by restart.');
});

test('#13 a failing refund does not replace the original analysis error', async () => {
  const logged = [];
  fx = build(freshDb(), { logger: { ...silentLogger, error: (m) => logged.push(m) } });
  stub.respondWith(() => ({ status: 500, json: { error: { message: 'boom', type: 'server_error' } } }));
  const u = fx.makeUser('a@x.com');
  fx.credits.grant({ userId: u.id, amount: 1 });
  fx.credits.refund = () => {
    throw new Error('ledger write failed');
  };
  await assert.rejects(
    fx.analysisService.analyzeNow({ user: u, sampleType: 'urine', jpeg, source: 'front' }),
    ProviderError,
  );
  assert.equal(logged.length, 1);
});

function twoConnections(marker, hook) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reg-c-'));
  const file = path.join(dir, 'db.sqlite');
  const a = openDatabase(file);
  migrate(a);
  const b = openDatabase(file);
  b.pragma('busy_timeout = 0');
  const bindAll = (target) =>
    new Proxy(target, {
      get(t, p) {
        const v = Reflect.get(t, p);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
  let fired = false;
  const proxied = new Proxy(a, {
    get(t, p) {
      if (p === 'prepare') {
        return (sql) => {
          const stmt = t.prepare(sql);
          if (!sql.includes(marker)) return stmt;
          return new Proxy(stmt, {
            get(s, q) {
              if (q === 'get') {
                return (...args) => {
                  const row = s.get(...args);
                  if (!fired) {
                    fired = true;
                    hook(b);
                  }
                  return row;
                };
              }
              const v = Reflect.get(s, q);
              return typeof v === 'function' ? v.bind(s) : v;
            },
          });
        };
      }
      return bindAll(t)[p];
    },
  });
  const cleanup = () => {
    a.close();
    b.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { a, b, proxied, cleanup };
}

test('#14 credit reservation holds the write lock from the balance read to the insert', () => {
  let otherError = null;
  let userId;
  const { a, proxied, cleanup } = twoConnections('SUM(delta)', (b) => {
    try {
      createCreditsRepository(b).reserve(userId);
    } catch (e) {
      otherError = e;
    }
  });
  try {
    userId = insertBareUser(a, { email: 'a@x.com' });
    createCreditsRepository(a).grant({ userId, amount: 1 });
    const repo = createCreditsRepository(proxied);
    assert.doesNotThrow(() => repo.reserve(userId));
    assert.match(String(otherError?.code), /SQLITE_BUSY/);
    assert.equal(createCreditsRepository(a).balance(userId), 0);
  } finally {
    cleanup();
  }
});

test('#14 version insert holds the write lock from the max read to the insert', () => {
  let otherError = null;
  const { proxied, cleanup } = twoConnections('MAX(version)', (b) => {
    try {
      createVersionsRepository(b).insert({ block: 'prompt_shared', body: 'other' });
    } catch (e) {
      otherError = e;
    }
  });
  try {
    const repo = createVersionsRepository(proxied);
    assert.equal(repo.insert({ block: 'prompt_shared', body: 'mine' }), 1);
    assert.match(String(otherError?.code), /SQLITE_BUSY/);
  } finally {
    cleanup();
  }
});

test('#20 a user disabled while their job runs is not charged and gets no saved result', async () => {
  const u = fx.makeUser('a@x.com');
  const admin = fx.makeUser('admin@x.com', 'admin');
  fx.credits.grant({ userId: u.id, amount: 1 });
  stub.respondWith((body) => {
    fx.usersService.disable(u.id, admin.id);
    return JSON.stringify(validResult('urine'));
  });
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  await fx.queueService.idle();
  const job = fx.jobs.byId(id);
  assert.equal(job.status, 'failed');
  assert.equal(job.error, CANCELLED);
  assert.equal(job.analysis_id, null);
  assert.equal(fx.analyses.all({}).length, 0);
  assert.equal(fx.credits.balance(u.id), 1);
});

test('#20 a user deleted while their job runs leaves nothing behind', async () => {
  const u = fx.makeUser('a@x.com');
  const admin = fx.makeUser('admin@x.com', 'admin');
  fx.credits.grant({ userId: u.id, amount: 1 });
  stub.respondWith(() => {
    fx.usersService.remove(u.id, admin.id);
    return JSON.stringify(validResult('urine'));
  });
  const id = fx.queueService.enqueue({ user: u, sampleType: 'urine', jpeg });
  await fx.queueService.idle();
  assert.equal(fx.jobs.byId(id), null);
  assert.equal(fx.analyses.all({}).length, 0);
  assert.equal(fx.queueService.size(), 0);
});

test('#21 overlong reply text is trimmed and cut to the limits instead of failing the analysis', async () => {
  const admin = fx.makeUser('admin@x.com', 'admin');
  stub.respondWith(() =>
    JSON.stringify(
      validResult('urine', {
        color_description: `  ${'x'.repeat(400)}  `,
        limiting_factors: [' short ', 'y'.repeat(200)],
      }),
    ),
  );
  const row = await fx.analysisService.analyzeNow({ user: admin, sampleType: 'urine', jpeg, source: 'front' });
  assert.equal(row.color_description, 'x'.repeat(300));
  assert.deepEqual(row.limiting_factors, ['short', 'y'.repeat(160)]);
});
