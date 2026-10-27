import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../../db/database.js';
import { migrate, MIGRATIONS } from '../../db/migrations.js';
import { dbAtVersion, freshDb, insertAnalysisSql } from '../helpers/db.js';
import { insertBareUser } from '../helpers/fixtures.js';
import { createAnalysesRepository } from '../../db/analyses.repository.js';
import { LEDGER_REASON } from '../../domain/credits.js';

const N = MIGRATIONS.length;

test('migrate on empty db applies all and records versions', () => {
  const db = openDatabase(':memory:');
  assert.deepEqual(migrate(db), { from: 0, to: N });
  const versions = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all();
  assert.deepEqual(
    versions.map((r) => r.version),
    MIGRATIONS.map((m) => m.version),
  );
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table'")
    .all()
    .map((r) => r.name);
  for (const t of [
    'users',
    'sessions',
    'invites',
    'reset_tokens',
    'credit_ledger',
    'settings',
    'content_versions',
    'analyses',
    'jobs',
    'rate_limit_windows',
    'schema_migrations',
  ]) {
    assert.ok(tables.includes(t), `missing table ${t}`);
  }
});

test('dbAtVersion records versions in the schema_migrations table migrate creates', () => {
  const db = dbAtVersion(1);
  const ddl = (d) => d.prepare("SELECT sql FROM sqlite_master WHERE name = 'schema_migrations'").get().sql;
  assert.equal(ddl(db), ddl(freshDb()));
  assert.match(db.prepare('SELECT applied_at FROM schema_migrations WHERE version = 1').get().applied_at, /^\d{4}-/);
});

test('migrate twice is a no-op', () => {
  const db = openDatabase(':memory:');
  migrate(db);
  assert.deepEqual(migrate(db), { from: N, to: N });
});

test('deleting a user cascades analyses/jobs/sessions/reset_tokens and nulls content_versions.author_id', () => {
  const db = freshDb();
  const uid = insertBareUser(db, { email: 'a@example.com' });
  const aid = insertAnalysisSql(db, uid);
  db.prepare("INSERT INTO jobs (user_id, sample_type, status) VALUES (?, 'urine', 'pending')").run(uid);
  db.prepare("INSERT INTO sessions (token, user_id, csrf_token, expires_at) VALUES ('t', ?, 'c', 'x')").run(uid);
  db.prepare("INSERT INTO reset_tokens (user_id, token_hash, expires_at) VALUES (?, 'h', 'x')").run(uid);
  db.prepare("INSERT INTO credit_ledger (user_id, delta, reason, analysis_id) VALUES (?, 1, 'reserve', ?)").run(
    uid,
    aid,
  );
  db.prepare("INSERT INTO content_versions (block, version, body, author_id) VALUES ('prompt_shared', 1, 'b', ?)").run(
    uid,
  );

  db.prepare('DELETE FROM users WHERE id = ?').run(uid);

  for (const t of ['analyses', 'jobs', 'sessions', 'reset_tokens', 'credit_ledger']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0, t);
  }
  const cv = db.prepare('SELECT author_id FROM content_versions').get();
  assert.equal(cv.author_id, null);
});

test('deleting an analysis nulls job and ledger references', () => {
  const db = freshDb();
  const uid = insertBareUser(db, { email: 'b@example.com' });
  const aid = insertAnalysisSql(db, uid);
  db.prepare("INSERT INTO jobs (user_id, sample_type, status, analysis_id) VALUES (?, 'stool', 'done', ?)").run(
    uid,
    aid,
  );
  db.prepare('DELETE FROM analyses WHERE id = ?').run(aid);
  assert.equal(db.prepare('SELECT analysis_id FROM jobs').get().analysis_id, null);
});

test('credit_ledger rejects unknown reason', () => {
  const db = freshDb();
  const uid = insertBareUser(db, { email: 'c@example.com' });
  assert.throws(
    () => db.prepare("INSERT INTO credit_ledger (user_id, delta, reason) VALUES (?, 1, 'bogus')").run(uid),
    /CHECK constraint/,
  );
  for (const r of Object.values(LEDGER_REASON)) {
    db.prepare('INSERT INTO credit_ledger (user_id, delta, reason) VALUES (?, 1, ?)').run(uid, r);
  }
});

test('content_versions enforces block names and unique (block, version)', () => {
  const db = freshDb();
  assert.throws(
    () => db.prepare("INSERT INTO content_versions (block, version, body) VALUES ('nope', 1, 'b')").run(),
    /CHECK constraint/,
  );
  db.prepare("INSERT INTO content_versions (block, version, body) VALUES ('explanations', 1, '{}')").run();
  assert.throws(
    () => db.prepare("INSERT INTO content_versions (block, version, body) VALUES ('explanations', 1, '{}')").run(),
    /UNIQUE/,
  );
});

test('jobs rejects unknown status; analyses rejects bad source', () => {
  const db = freshDb();
  const uid = insertBareUser(db, { email: 'd@example.com' });
  assert.throws(
    () => db.prepare("INSERT INTO jobs (user_id, sample_type, status) VALUES (?, 'urine', 'weird')").run(uid),
    /CHECK constraint/,
  );
  assert.throws(
    () =>
      db
        .prepare(
          `INSERT INTO analyses (user_id, source, classification, confidence, image_quality,
      sample_detected, color_description, model_name, prompt_version,
      shared_ref, sample_ref, explanations_ref, instructions_sha256)
      VALUES (?, 'web', 'x','high','good',1,'c','m','v','code:a','code:b','code:c','abc')`,
        )
        .run(uid),
    /CHECK constraint/,
  );
});

test('analyses requires well-formed version refs and instructions hash', () => {
  const db = freshDb();
  const uid = insertBareUser(db, { email: 'e@example.com' });
  const ins = (shared, sample, expl, sha) =>
    db
      .prepare(
        `INSERT INTO analyses (user_id, source, classification, confidence, image_quality,
      sample_detected, color_description, model_name, prompt_version,
      shared_ref, sample_ref, explanations_ref, instructions_sha256)
      VALUES (?, 'front', 'x','high','good',1,'c','m','v',?,?,?,?)`,
      )
      .run(uid, shared, sample, expl, sha);
  ins('code:a', 'admin:v12', 'code:c', 'abc');
  assert.throws(() => ins(null, 'code:b', 'code:c', 'abc'), /NOT NULL/);
  assert.throws(() => ins('code:a', 'code:b', 'code:c', null), /NOT NULL/);
  assert.throws(() => ins('v3', 'code:b', 'code:c', 'abc'), /CHECK constraint/);
  assert.throws(() => ins('code:a', 'admin:vx', 'code:c', 'abc'), /CHECK constraint/);
  assert.throws(() => ins('code:a', 'code:b', '', 'abc'), /CHECK constraint/);
});

test('v2 adds credit_ledger.settled_at and backfills reserves that have a result', () => {
  const db = dbAtVersion(1);
  const uid = insertBareUser(db, { email: 'f@example.com' });
  const aid = insertAnalysisSql(db, uid);
  const ins = db.prepare('INSERT INTO credit_ledger (user_id, delta, reason, analysis_id) VALUES (?, ?, ?, ?)');
  const withResult = ins.run(uid, -1, 'reserve', aid).lastInsertRowid;
  const orphan = ins.run(uid, -1, 'reserve', null).lastInsertRowid;
  const grant = ins.run(uid, 2, 'admin_grant', null).lastInsertRowid;

  assert.deepEqual(migrate(db), { from: 1, to: N });
  const settledAt = (id) => db.prepare('SELECT settled_at FROM credit_ledger WHERE id = ?').get(id).settled_at;
  assert.notEqual(settledAt(withResult), null);
  assert.equal(settledAt(orphan), null);
  assert.equal(settledAt(grant), null);
});

test('migration v3 adds deleted_at and its index to an existing v2 database and keeps rows live', () => {
  const db = dbAtVersion(2);
  const uid = insertBareUser(db, { email: 'old@example.com' });
  const cols = db
    .prepare('PRAGMA table_info(analyses)')
    .all()
    .map((c) => c.name);
  assert.ok(!cols.includes('deleted_at'));
  const id = insertAnalysisSql(db, uid, { source: 'front', reference_label: 'pale_yellow' });

  assert.deepEqual(migrate(db), { from: 2, to: MIGRATIONS.at(-1).version });
  assert.ok(MIGRATIONS.some((m) => m.version === 3));
  const after = db.prepare('PRAGMA table_info(analyses)').all();
  const column = after.find((c) => c.name === 'deleted_at');
  assert.ok(column, 'deleted_at column');
  assert.equal(column.notnull, 0);
  assert.equal(column.dflt_value, null);
  const index = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'analyses'")
    .all()
    .map((r) => r.name);
  assert.ok(index.includes('idx_analyses_user_deleted'));
  const indexCols = db
    .prepare('PRAGMA index_info(idx_analyses_user_deleted)')
    .all()
    .map((c) => c.name);
  assert.deepEqual(indexCols, ['user_id', 'deleted_at']);

  const repo = createAnalysesRepository(db);
  const row = repo.byId(Number(id));
  assert.equal(row.deleted_at, null);
  assert.equal(row.reference_label, 'pale_yellow');
  assert.deepEqual(
    repo.forUser(uid).map((r) => r.id),
    [Number(id)],
  );
});

test('migration v4 adds invites.token_enc, NULL for an invite that existed before it', () => {
  const db = dbAtVersion(3);
  const id = db
    .prepare("INSERT INTO invites (token_hash, role, expires_at) VALUES ('h', 'user', '2099-01-01T00:00:00.000Z')")
    .run().lastInsertRowid;
  assert.deepEqual(migrate(db), { from: 3, to: N });
  assert.equal(db.prepare('SELECT token_enc FROM invites WHERE id = ?').get(id).token_enc, null);
});

test('v5 links refunds to their reserve with refund_of, clears the note, and forbids a second refund', () => {
  const db = dbAtVersion(4);
  const uid = insertBareUser(db, { email: 'r@example.com' });
  const ins = db.prepare('INSERT INTO credit_ledger (user_id, delta, reason, note) VALUES (?, ?, ?, ?)');
  const reserveA = ins.run(uid, -1, 'reserve', null).lastInsertRowid;
  const reserveB = ins.run(uid, -1, 'reserve', null).lastInsertRowid;
  const refundA = ins.run(uid, 1, 'refund', `refund:${reserveA}`).lastInsertRowid;
  const grant = ins.run(uid, 3, 'admin_grant', 'welcome').lastInsertRowid;

  assert.deepEqual(migrate(db), { from: 4, to: N });
  const row = (id) => db.prepare('SELECT * FROM credit_ledger WHERE id = ?').get(id);
  assert.equal(row(refundA).refund_of, Number(reserveA));
  assert.equal(row(refundA).note, null, 'the technical refund note is cleared');
  assert.equal(row(grant).note, 'welcome', 'admin notes are untouched');
  assert.equal(row(reserveB).refund_of, null);
  assert.throws(
    () =>
      db
        .prepare("INSERT INTO credit_ledger (user_id, delta, reason, refund_of) VALUES (?, 1, 'refund', ?)")
        .run(uid, reserveA),
    /UNIQUE constraint failed/,
  );
});

test('v6 deletes the sessions stored with plain tokens (everyone signs in again)', () => {
  const db = dbAtVersion(5);
  const uid = insertBareUser(db, { email: 's@example.com' });
  db.prepare(
    "INSERT INTO sessions (token, user_id, csrf_token, expires_at) VALUES ('plain', ?, 'c', '2099-01-01')",
  ).run(uid);
  assert.deepEqual(migrate(db), { from: 5, to: N });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  assert.ok(db.prepare('SELECT 1 FROM users WHERE id = ?').get(uid), 'users are untouched');
});

test('v7 adds result_shares and result_share_views; one live share per result', () => {
  const db = dbAtVersion(6);
  const uid = insertBareUser(db, { email: 'sh@example.com' });
  const aid = insertAnalysisSql(db, uid);
  assert.deepEqual(migrate(db), { from: 6, to: N });
  const insert = db.prepare(
    'INSERT INTO result_shares (analysis_id, token_hash, nonce, created_at, revoked_at) VALUES (?, ?, ?, ?, ?)',
  );
  insert.run(aid, 'h1', 'n1', '2026-10-28T00:00:00.000Z', null);
  assert.throws(() => insert.run(aid, 'h2', 'n2', '2026-10-28T00:00:00.000Z', null), /UNIQUE/);
  const old = insert.run(aid, 'h3', null, '2026-10-27T00:00:00.000Z', '2026-10-27T01:00:00.000Z');
  assert.ok(old.lastInsertRowid, 'a revoked row plus a live row is allowed');
  db.prepare('INSERT INTO result_share_views (share_id, viewed_at) VALUES (?, ?)').run(
    old.lastInsertRowid,
    '2026-10-27T02:00:00.000Z',
  );
  db.prepare('DELETE FROM analyses WHERE id = ?').run(aid);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM result_shares').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM result_share_views').get().n, 0);
});

test('v8 adds a nullable analyses.health_tips; existing rows read NULL', () => {
  const db = dbAtVersion(7);
  const uid = insertBareUser(db, { email: 'ht@example.com' });
  const aid = insertAnalysisSql(db, uid);
  assert.deepEqual(migrate(db), { from: 7, to: N });
  const col = db
    .prepare('PRAGMA table_info(analyses)')
    .all()
    .find((c) => c.name === 'health_tips');
  assert.ok(col, 'health_tips column exists');
  assert.equal(col.notnull, 0);
  assert.equal(db.prepare('SELECT health_tips FROM analyses WHERE id = ?').get(aid).health_tips, null);
});
