import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../../db/database.js';
import { migrate } from '../../db/migrations.js';
import { codeDefault, EXPLANATIONS_BLOCK, SHARED_BLOCK } from '../../domain/blocks.js';
import { EXPLANATION_STEPS, PROMPT_STEPS } from '../../scripts/seed-demo/data.js';
import { build, capturedOn } from '../../scripts/build-screenshot-gallery.js';
import { E2E_DIR_ENV, e2eDir } from '../../scripts/shared/e2e-env.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/seed-demo.js', import.meta.url));
const ADMIN_EMAIL = 'seed-owner@example.com';

function seedEnv(file, extra = {}) {
  return {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot ?? '',
    FLUSHED_SKIP_ENV_FILE: '1',
    DATABASE_PATH: file,
    ADMIN_EMAIL,
    ADMIN_PASSWORD: 'seed owner long password',
    ...extra,
  };
}

function runSeed(file, { args = [], env = {} } = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    env: seedEnv(file, env),
    encoding: 'utf8',
    timeout: 120_000,
  });
}

function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function withDb(file, fn) {
  const db = openDatabase(file);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

let seeded;
function seededDb(t) {
  if (!seeded) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-regress-seed-'));
    const file = path.join(dir, 'demo.sqlite');
    const result = runSeed(file);
    seeded = { dir, file, result, finishedAt: new Date().toISOString() };
    process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  }
  assert.equal(seeded.result.status, 0, seeded.result.stderr);
  return seeded;
}

test('bug 4: the demo seeder refuses a production configuration unless --allow-production is passed', (t) => {
  const dir = tempDir(t, 'flushed-regress-prod-');
  const file = path.join(dir, 'demo.sqlite');
  const prodEnv = {
    NODE_ENV: 'production',
    SESSION_SECRET: 'a-unique-random-session-secret-for-this-test-only-0123456789',
    PUBLIC_URL: 'https://flushed.example.com',
  };
  const refused = runSeed(file, { env: prodEnv });
  assert.notEqual(refused.status, 0, 'non-zero exit');
  assert.match(refused.stderr, /production/i);
  assert.match(refused.stderr, /--allow-production/);
  assert.doesNotMatch(refused.stdout, /Demo data written/);
  assert.equal(fs.existsSync(file), false, 'no database was opened or written');

  const allowed = runSeed(file, { env: prodEnv, args: ['--allow-production'] });
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.match(allowed.stdout, /Demo data written/);
});

test('bug 30: the demo seed writes no review or trash time after the run', (t) => {
  const { file, finishedAt } = seededDb(t);
  withDb(file, (db) => {
    const max = (sql) => db.prepare(sql).get().t;
    const reviewed = max('SELECT MAX(reviewed_at) AS t FROM analyses');
    const deleted = max('SELECT MAX(deleted_at) AS t FROM analyses');
    assert.ok(reviewed && reviewed <= finishedAt, `reviewed_at ${reviewed} is not after ${finishedAt}`);
    assert.ok(deleted && deleted <= finishedAt, `deleted_at ${deleted} is not after ${finishedAt}`);
    const late = db
      .prepare('SELECT COUNT(*) AS n FROM analyses WHERE reviewed_at < created_at OR deleted_at < created_at')
      .get().n;
    assert.equal(late, 0, 'reviews and trash come after their result');
  });
});

test('bug 31: restore steps restore the versions this run created when content_versions already has rows', (t) => {
  const dir = tempDir(t, 'flushed-regress-versions-');
  const file = path.join(dir, 'demo.sqlite');
  withDb(file, (db) => {
    migrate(db);
    const insert = db.prepare('INSERT INTO content_versions (block, version, body, message) VALUES (?, ?, ?, ?)');
    insert.run(SHARED_BLOCK, 1, 'Admin edit one', 'pre-existing');
    insert.run(SHARED_BLOCK, 2, 'Admin edit two', 'pre-existing');
    const explanations = structuredClone(codeDefault(EXPLANATIONS_BLOCK).body);
    explanations.general_note = 'Edited before the demo.';
    insert.run(EXPLANATIONS_BLOCK, 1, JSON.stringify(explanations), 'pre-existing');
  });
  const result = runSeed(file);
  assert.equal(result.status, 0, result.stderr);

  withDb(file, (db) => {
    const steps = { ...PROMPT_STEPS, [EXPLANATIONS_BLOCK]: EXPLANATION_STEPS };
    for (const [block, list] of Object.entries(steps)) {
      const rows = db
        .prepare(
          "SELECT version, body, restored_from FROM content_versions WHERE block = ? AND message IS NOT 'pre-existing' ORDER BY version",
        )
        .all(block);
      assert.equal(rows.length, list.length, `${block}: one version per step`);
      list.forEach((step, i) => {
        if (!step.restore) return;
        const target = rows[step.restore - 1];
        assert.equal(rows[i].restored_from, target.version, `${block} step ${i + 1} restores step ${step.restore}`);
        assert.equal(rows[i].body, target.body, `${block} step ${i + 1} has the restored body`);
      });
    }
  });
});

test('bug 32: restore steps carry no message the versions service would drop', () => {
  for (const step of [...Object.values(PROMPT_STEPS).flat(), ...EXPLANATION_STEPS]) {
    if (step.restore) assert.equal(step.message, undefined, `restore ${step.restore} has no dead message`);
    else assert.ok(step.message, 'every saved step has a message');
  }
});

test('bug 32: each demo result records the block version in effect at its saved time', (t) => {
  const { file } = seededDb(t);
  withDb(file, (db) => {
    const versionAt = db.prepare('SELECT MAX(version) AS v FROM content_versions WHERE block = ? AND created_at <= ?');
    const rows = db
      .prepare('SELECT id, sample_type, created_at, shared_ref, sample_ref, explanations_ref FROM analyses')
      .all();
    assert.ok(rows.length > 0);
    for (const r of rows) {
      for (const [block, ref] of [
        [SHARED_BLOCK, r.shared_ref],
        [`prompt_${r.sample_type}`, r.sample_ref],
        [EXPLANATIONS_BLOCK, r.explanations_ref],
      ]) {
        const { v } = versionAt.get(block, r.created_at);
        if (v) assert.equal(ref, `admin:v${v}`, `analysis ${r.id} ${block} at ${r.created_at}`);
        else assert.match(ref, /^code:/, `analysis ${r.id} ${block} at ${r.created_at}`);
      }
    }
  });
});

test('bug 32: demo users may spend their last credit, as canAfford allows', (t) => {
  const { file } = seededDb(t);
  withDb(file, (db) => {
    const zero = db
      .prepare(
        `SELECT COUNT(*) AS n FROM users u WHERE u.email LIKE '%@demo.flushed.test' AND u.disabled = 0
           AND (SELECT COALESCE(SUM(delta), 0) FROM credit_ledger WHERE user_id = u.id) = 0`,
      )
      .get().n;
    assert.ok(zero > 0, 'at least one enabled demo user spent every credit');
  });
});

test('bug 32: a failed job reserve is dated at the job start and its refund at the failure', (t) => {
  const { file } = seededDb(t);
  withDb(file, (db) => {
    const rows = db
      .prepare(
        `SELECT j.created_at AS started, j.finished_at AS finished, r.created_at AS reserved, f.created_at AS refunded
           FROM jobs j
           JOIN credit_ledger r ON r.job_id = j.id AND r.reason = 'reserve'
           JOIN credit_ledger f ON f.refund_of = r.id
          WHERE j.status = 'failed'`,
      )
      .all();
    assert.ok(rows.length > 0, 'failed jobs with refunds');
    for (const row of rows) {
      assert.equal(row.reserved, row.started, 'reserve at job start');
      assert.equal(row.refunded, row.finished, 'refund at the failure');
      assert.ok(row.refunded > row.reserved, 'refund after the reserve');
    }
  });
});

test('bug 32: an env admin created by the seed is dated before the credits it granted', (t) => {
  const { file } = seededDb(t);
  withDb(file, (db) => {
    const admin = db.prepare('SELECT id, created_at FROM users WHERE email = ?').get(ADMIN_EMAIL);
    const first = db.prepare('SELECT MIN(created_at) AS t FROM credit_ledger WHERE actor_id = ?').get(admin.id).t;
    assert.ok(first, 'the admin granted credits');
    assert.ok(admin.created_at <= first, `admin created ${admin.created_at}, first grant ${first}`);
  });
});

function writeManifest(dir, project, manifest) {
  const file = path.join(dir, project, 'manifest.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(manifest));
}

test('bug 41: capturedOn skips an unparsable capturedAt instead of throwing', (t) => {
  const dir = tempDir(t, 'flushed-regress-gallery-');
  writeManifest(dir, 'desktop', { project: 'desktop', capturedAt: 'not a date', shots: [] });
  writeManifest(dir, 'mobile', { project: 'mobile', capturedAt: '2026-03-04T10:00:00.000Z', shots: [] });
  assert.equal(capturedOn(dir), '2026-03-04');
  writeManifest(dir, 'mobile', { project: 'mobile', capturedAt: 'also bad', shots: [] });
  assert.equal(capturedOn(dir), '1970-01-01');
});

test('bug 41: the gallery build treats a manifest without a shots array as empty', (t) => {
  const dir = tempDir(t, 'flushed-regress-gallery-');
  writeManifest(dir, 'desktop', { project: 'desktop', capturedAt: '2026-03-04T10:00:00.000Z' });
  writeManifest(dir, 'mobile', {
    project: 'mobile',
    capturedAt: '2026-03-01T10:00:00.000Z',
    shots: [{ file: 'a.png', section: 'x', title: 'Phone shot', text: 'Text' }],
  });
  assert.equal(build(dir), 1);
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  assert.match(html, /Phone shot/);
  assert.match(html, /Captured 2026-03-04/);
  assert.ok(fs.existsSync(path.join(dir, 'gallery.js')));
});

const savedE2eDir = process.env[E2E_DIR_ENV];
afterEach(() => {
  if (savedE2eDir === undefined) delete process.env[E2E_DIR_ENV];
  else process.env[E2E_DIR_ENV] = savedE2eDir;
});

test('bug 41: e2eDir does not throw when a stale folder cannot be removed', (t) => {
  if (process.getuid?.() === 0) return t.skip('root can remove any folder');
  const exitedPid = spawnSync(process.execPath, ['-e', '']).pid;
  const stale = fs.mkdtempSync(path.join(os.tmpdir(), `flushed-e2e-${exitedPid}-`));
  const locked = path.join(stale, 'locked');
  fs.mkdirSync(locked);
  fs.writeFileSync(path.join(locked, 'file'), '');
  fs.chmodSync(locked, 0o500);
  let dir;
  t.after(() => {
    fs.chmodSync(locked, 0o700);
    for (const d of [stale, dir]) if (d) fs.rmSync(d, { recursive: true, force: true });
  });
  delete process.env[E2E_DIR_ENV];
  dir = e2eDir();
  assert.ok(fs.statSync(dir).isDirectory());
});

test('bug 41: e2eDir removes folders older than 24 hours even when their PID is alive', (t) => {
  const old = fs.mkdtempSync(path.join(os.tmpdir(), `flushed-e2e-${process.pid}-`));
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), `flushed-e2e-${process.pid}-`));
  const dayAgo = new Date(Date.now() - 25 * 60 * 60 * 1000);
  fs.utimesSync(old, dayAgo, dayAgo);
  let dir;
  t.after(() => {
    for (const d of [old, fresh, dir]) if (d) fs.rmSync(d, { recursive: true, force: true });
  });
  delete process.env[E2E_DIR_ENV];
  dir = e2eDir();
  assert.equal(fs.existsSync(old), false, 'old folder removed');
  assert.equal(fs.existsSync(fresh), true, 'recent folder of a live process kept');
});
