import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDatabase } from '../../db/database.js';
import { migrate } from '../../db/migrations.js';
import { CATEGORIES, SAMPLE_TYPES } from '../../domain/categories.js';
import { DESCRIPTIONS, GENERIC_DESCRIPTION, describeColor } from '../../scripts/seed-demo/data.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/seed-demo.js', import.meta.url));

function runSeed(file) {
  return execFileSync(process.execPath, [SCRIPT], seedOptions(file));
}

function seedOptions(file) {
  return {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot ?? '',
      FLUSHED_SKIP_ENV_FILE: '1',
      DATABASE_PATH: file,
      ADMIN_EMAIL: 'seed-owner@example.com',
      ADMIN_PASSWORD: 'seed owner long password',
    },
    encoding: 'utf8',
  };
}

test('the demo seed fills a fresh database once, after a backup, and refuses a second run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-seed-'));
  const file = path.join(dir, 'demo.sqlite');
  try {
    assert.match(runSeed(file), /Demo data written/);
    const backups = () => fs.readdirSync(dir).filter((name) => name.startsWith('backup-before-demo-'));
    assert.equal(backups().length, 1);

    const db = openDatabase(file);
    try {
      const count = (sql) => db.prepare(sql).get().n;
      assert.ok(count("SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@demo.flushed.test'") >= 2, 'demo users');
      const total = count('SELECT COUNT(*) AS n FROM analyses');
      assert.ok(total > 0, 'demo results');
      assert.equal(
        count(
          "SELECT COUNT(*) AS n FROM analyses a JOIN users u ON u.id = a.user_id WHERE u.email NOT LIKE '%@demo.flushed.test' AND u.role <> 'admin'",
        ),
        0,
        'every result belongs to a demo user or an admin',
      );
      for (const type of SAMPLE_TYPES) {
        const seen = db
          .prepare('SELECT DISTINCT classification AS c FROM analyses WHERE sample_type = ? ORDER BY c')
          .all(type)
          .map((r) => r.c);
        assert.deepEqual(seen, [...CATEGORIES[type]].sort(), `every ${type} category appears`);
      }
      assert.equal(
        count('SELECT COUNT(*) AS n FROM analyses WHERE health_tips IS NULL'),
        0,
        'every demo result has health tips',
      );
      for (const level of ['routine', 'soon', 'urgent']) {
        assert.ok(
          count(`SELECT COUNT(*) AS n FROM analyses WHERE json_extract(health_tips, '$.urgency') = '${level}'`) > 0,
          level,
        );
      }
      const reviewed = count('SELECT COUNT(*) AS n FROM analyses WHERE reviewed_at IS NOT NULL');
      assert.ok(reviewed > 0 && reviewed < total, 'some results are reviewed, some are not');
      assert.ok(count("SELECT COUNT(*) AS n FROM jobs WHERE status = 'failed'") > 0, 'failed jobs');
      assert.ok(count('SELECT COUNT(*) AS n FROM content_versions') >= 60);
      assert.equal(
        count(
          'SELECT COUNT(*) AS n FROM users u WHERE (SELECT COALESCE(SUM(delta), 0) FROM credit_ledger WHERE user_id = u.id) < 0',
        ),
        0,
      );
    } finally {
      db.close();
    }

    assert.match(runSeed(file), /already present; nothing written/);
    assert.equal(backups().length, 1, 'no backup for a refused run');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a demo seed that fails part-way leaves no demo data behind, and a rerun then succeeds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-seed-'));
  const file = path.join(dir, 'demo.sqlite');
  try {
    const prepared = openDatabase(file);
    migrate(prepared);
    prepared.exec(
      "CREATE TRIGGER no_invites BEFORE INSERT ON invites BEGIN SELECT RAISE(ABORT, 'invites refused'); END",
    );
    prepared.close();
    assert.throws(() => execFileSync(process.execPath, [SCRIPT], seedOptions(file)), /invites refused/);

    const db = openDatabase(file);
    try {
      const count = (sql) => db.prepare(sql).get().n;
      assert.equal(count("SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@demo.flushed.test'"), 0);
      assert.equal(count('SELECT COUNT(*) AS n FROM analyses'), 0);
      assert.equal(count('SELECT COUNT(*) AS n FROM jobs'), 0);
      assert.equal(count('SELECT COUNT(*) AS n FROM credit_ledger'), 0);
      assert.equal(count('SELECT COUNT(*) AS n FROM content_versions'), 0);
      db.exec('DROP TRIGGER no_invites');
    } finally {
      db.close();
    }

    assert.match(runSeed(file), /Demo data written/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the demo data describes every category of each sample type, and falls back for a new one', () => {
  for (const type of SAMPLE_TYPES) {
    for (const category of CATEGORIES[type]) {
      assert.ok(DESCRIPTIONS[type][category], `${type}/${category} has a description`);
      assert.equal(describeColor(type, category), DESCRIPTIONS[type][category]);
    }
  }
  assert.equal(describeColor('urine', 'not_a_category_yet'), GENERIC_DESCRIPTION);
});

test('importing the seed script runs nothing and exports main', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-seed-'));
  const file = path.join(dir, 'demo.sqlite');
  try {
    const probe = `const m = await import(${JSON.stringify(pathToFileURL(SCRIPT).href)}); console.log(typeof m.main);`;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', probe], seedOptions(file));
    assert.equal(out.trim(), 'function');
    assert.equal(fs.existsSync(file), false, 'no database was opened');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
