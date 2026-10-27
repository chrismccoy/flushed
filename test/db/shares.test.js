import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from '../helpers/db.js';
import { createSharesRepository } from '../../db/shares.repository.js';
import { createAnalysesRepository } from '../../db/analyses.repository.js';
import { analysisRow, insertBareUser } from '../helpers/fixtures.js';
import { hashToken } from '../../lib/tokens.js';

function setup() {
  const db = freshDb();
  const userId = insertBareUser(db, { email: 'o@example.com' });
  const analysisId = createAnalysesRepository(db).insert(analysisRow(userId));
  const clock = { t: new Date('2026-10-28T10:00:00.000Z') };
  const shares = createSharesRepository(db, { now: () => clock.t });
  return { db, shares, userId, analysisId, clock };
}

test('insert and liveForAnalysis', () => {
  const { shares, analysisId } = setup();
  assert.equal(shares.liveForAnalysis(analysisId), null);
  const id = shares.insert({ analysisId, token: 't', nonce: 'n' });
  const row = shares.liveForAnalysis(analysisId);
  assert.equal(row.id, id);
  assert.equal(row.nonce, 'n');
  assert.equal(row.created_at, '2026-10-28T10:00:00.000Z');
  assert.equal(shares.byId(id).token_hash, hashToken('t'), 'stores only the hash of the token');
});

test('revoke clears the nonce and returns false the second time', () => {
  const { shares, analysisId, userId } = setup();
  const id = shares.insert({ analysisId, token: 't', nonce: 'n' });
  assert.equal(shares.revoke(id, userId), true);
  const row = shares.byId(id);
  assert.equal(row.nonce, null);
  assert.equal(row.revoked_by, userId);
  assert.ok(row.revoked_at);
  assert.equal(shares.revoke(id, userId), false);
  assert.equal(shares.liveForAnalysis(analysisId), null);
});

test('recordView counts, stamps from the clock and truncates the user-agent', () => {
  const { shares, analysisId, clock } = setup();
  const id = shares.insert({ analysisId, token: 't', nonce: 'n' });
  clock.t = new Date('2026-10-29T08:00:00.000Z');
  shares.recordView(id, { ip: '1.2.3.4', userAgent: 'x'.repeat(300) });
  shares.recordView(id, { ip: '1.2.3.5', userAgent: null });
  const row = shares.byId(id);
  assert.equal(row.view_count, 2);
  assert.equal(row.last_viewed_at, '2026-10-29T08:00:00.000Z');
  const views = shares.views(id);
  assert.equal(views.length, 2);
  assert.deepEqual(
    views.map((v) => v.ip),
    ['1.2.3.0', '1.2.3.0'],
    'IPs are stored truncated to /24',
  );
  assert.equal(views.find((v) => v.user_agent !== null).user_agent.length, 200);
  assert.equal('country' in views[0], false, 'the unused country column is dropped');
});

test('purgeViewsBefore deletes old rows but leaves view_count', () => {
  const { shares, analysisId, clock } = setup();
  const id = shares.insert({ analysisId, token: 't', nonce: 'n' });
  shares.recordView(id, { ip: '10.0.1.1' });
  clock.t = new Date('2026-12-01T00:00:00.000Z');
  shares.recordView(id, { ip: '10.0.2.1' });
  assert.equal(shares.purgeViewsBefore('2026-11-01T00:00:00.000Z'), 1);
  assert.deepEqual(
    shares.views(id).map((v) => v.ip),
    ['10.0.2.0'],
  );
  assert.equal(shares.byId(id).view_count, 2);
});

test('byToken hashes the plain token and joins deleted_at, user_id and owner disabled', () => {
  const { db, shares, analysisId, userId } = setup();
  shares.insert({ analysisId, token: 't', nonce: 'n' });
  let row = shares.byToken('t');
  assert.equal(row.user_id, userId);
  assert.equal(row.deleted_at, null);
  assert.equal(row.owner_disabled, 0);
  db.prepare('UPDATE analyses SET deleted_at = ? WHERE id = ?').run('2026-10-28T11:00:00.000Z', analysisId);
  db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(userId);
  row = shares.byToken('t');
  assert.equal(row.deleted_at, '2026-10-28T11:00:00.000Z');
  assert.equal(row.owner_disabled, 1);
  assert.equal(shares.byToken('nope'), null);
  assert.equal(shares.byToken(hashToken('t')), null, 'the stored hash is not a usable token');
});

test('listLive, countLive and paging show live shares only', () => {
  const { db, shares, userId, analysisId } = setup();
  const second = createAnalysesRepository(db).insert(analysisRow(userId));
  const a = shares.insert({ analysisId, token: 't1', nonce: 'n' });
  const b = shares.insert({ analysisId: second, token: 't2', nonce: 'n' });
  assert.equal(shares.countLive(), 2);
  const rows = shares.listLive({ limit: 10 });
  assert.deepEqual(
    rows.map((r) => r.id),
    [b, a],
  );
  assert.equal(rows[0].owner_email, 'o@example.com');
  assert.equal(rows[0].sample_type, 'urine');
  assert.deepEqual(
    shares.listLive({ beforeId: b, limit: 10 }).map((r) => r.id),
    [a],
  );
  shares.revoke(a, userId);
  assert.equal(shares.countLive(), 1);
});

test('listLive parses its paging input: a string cursor still pages, a bad one is ignored, the limit is clamped', () => {
  const { db, shares, userId, analysisId } = setup();
  const second = createAnalysesRepository(db).insert(analysisRow(userId));
  const a = shares.insert({ analysisId, token: 't1', nonce: 'n' });
  const b = shares.insert({ analysisId: second, token: 't2', nonce: 'n' });
  assert.deepEqual(
    shares.listLive({ beforeId: String(b), limit: '10' }).map((r) => r.id),
    [a],
  );
  assert.deepEqual(
    shares.listLive({ beforeId: 'abc', limit: 10 }).map((r) => r.id),
    [b, a],
  );
  assert.equal(shares.listLive({ limit: 'abc' }).length, 2, 'a malformed limit falls back to the default');
  assert.equal(shares.listLive({ limit: 1 }).length, 1);
});

test('liveById joins owner and result details for a live share only', () => {
  const { db, shares, userId, analysisId } = setup();
  const id = shares.insert({ analysisId, token: 't', nonce: 'n' });
  const row = shares.liveById(id);
  assert.equal(row.id, id);
  assert.equal(row.analysis_id, analysisId);
  assert.equal(row.owner_email, 'o@example.com');
  assert.equal(row.sample_type, 'urine');
  assert.equal(row.view_count, 0);
  assert.equal(row.deleted_at, null);
  assert.deepEqual(Object.keys(row).sort(), Object.keys(shares.listLive({ limit: 1 })[0]).sort(), 'same columns');
  createAnalysesRepository(db).trashOwned(analysisId, userId);
  assert.ok(shares.liveById(id).deleted_at, 'a paused (trashed) share is still live');
  shares.revoke(id, userId);
  assert.equal(shares.liveById(id), null);
  assert.equal(shares.liveById(999999), null);
});

test('liveAnalysisIds includes a trashed result and ignores revoked and other users', () => {
  const { db, shares, userId, analysisId } = setup();
  const other = insertBareUser(db, { email: 'p@example.com' });
  const otherAnalysis = createAnalysesRepository(db).insert(analysisRow(other));
  const revokedAnalysis = createAnalysesRepository(db).insert(analysisRow(userId));
  shares.insert({ analysisId, token: 't1', nonce: 'n' });
  shares.insert({ analysisId: otherAnalysis, token: 't2', nonce: 'n' });
  shares.revoke(shares.insert({ analysisId: revokedAnalysis, token: 't3', nonce: 'n' }), userId);
  db.prepare('UPDATE analyses SET deleted_at = ? WHERE id = ?').run('2026-10-28T11:00:00.000Z', analysisId);
  assert.deepEqual([...shares.liveAnalysisIds(userId)], [analysisId]);
});
