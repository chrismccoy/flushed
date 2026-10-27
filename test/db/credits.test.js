import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from '../helpers/db.js';
import { insertAnalysis, insertBareUser } from '../helpers/fixtures.js';
import { createCreditsRepository } from '../../db/credits.repository.js';
import { createJobsRepository } from '../../db/jobs.repository.js';
import { NoCreditsError } from '../../lib/errors.js';
import { LEDGER_REASON } from '../../domain/credits.js';

function setup() {
  const db = freshDb();
  const uid = insertBareUser(db, { email: 'u@x.co' });
  const admin = insertBareUser(db, { email: 'a@x.co', role: 'admin' });
  return { db, credits: createCreditsRepository(db), uid, admin };
}

test('reserve with 0 credits throws NoCreditsError', () => {
  const { credits, uid } = setup();
  assert.throws(() => credits.reserve(uid), NoCreditsError);
  assert.equal(credits.balance(uid), 0);
});

test('reserve then refund restores balance', () => {
  const { credits, uid, admin } = setup();
  credits.grant({ userId: uid, amount: 2, actorId: admin, note: 'hi' });
  const entry = credits.reserve(uid);
  assert.equal(credits.balance(uid), 1);
  credits.refund(uid, entry);
  assert.equal(credits.balance(uid), 2);
  assert.throws(() => credits.refund(uid, entry), /already refunded/);
  assert.equal(credits.balance(uid), 2);
});

test('refund copies analysis/job link; rejects non-reserve entries', () => {
  const { db, credits, uid, admin } = setup();
  credits.grant({ userId: uid, amount: 1, actorId: admin });
  const entry = credits.reserve(uid, { jobId: null });
  const refundId = credits.refund(uid, entry);
  const row = db.prepare('SELECT * FROM credit_ledger WHERE id = ?').get(refundId);
  assert.equal(row.delta, 1);
  assert.equal(row.reason, 'refund');
  assert.equal(row.refund_of, entry, 'the refund points at its reserve');
  assert.equal(row.note, null, 'no technical note in the ledger');
  assert.throws(
    () =>
      db
        .prepare("INSERT INTO credit_ledger (user_id, delta, reason, refund_of) VALUES (?, 1, 'refund', ?)")
        .run(uid, entry),
    /UNIQUE constraint failed/,
  );
  const grantId = db.prepare("SELECT id FROM credit_ledger WHERE reason='admin_grant'").get().id;
  assert.throws(() => credits.refund(uid, grantId), /is not a reserve/);
  assert.throws(() => credits.refund(uid, 9999), /is not a reserve/);
});

test('refund and attachAnalysis carry job and analysis ids', () => {
  const { db, credits, uid, admin } = setup();
  db.exec('PRAGMA foreign_keys = OFF');
  credits.grant({ userId: uid, amount: 1, actorId: admin });
  const entry = credits.reserve(uid, { jobId: 7 });
  db.prepare('UPDATE credit_ledger SET analysis_id = 5 WHERE id = ?').run(entry);
  const rid = credits.refund(uid, entry);
  const row = db.prepare('SELECT * FROM credit_ledger WHERE id = ?').get(rid);
  assert.equal(row.job_id, 7);
  assert.equal(row.analysis_id, 5);
});

test('remove more than balance leaves 0', () => {
  const { credits, uid, admin } = setup();
  credits.grant({ userId: uid, amount: 3, actorId: admin });
  credits.remove({ userId: uid, amount: 10, actorId: admin, note: 'oops' });
  assert.equal(credits.balance(uid), 0);
  credits.remove({ userId: uid, amount: 1, actorId: admin });
  assert.equal(credits.balance(uid), 0);
  assert.ok(credits.ledger(uid).every((r) => r.delta !== 0));
});

test('grant and remove reject n < 1', () => {
  const { credits, uid, admin } = setup();
  for (const n of [0, -1, 1.5, NaN]) {
    assert.throws(() => credits.grant({ userId: uid, amount: n, actorId: admin }), RangeError);
    assert.throws(() => credits.remove({ userId: uid, amount: n, actorId: admin }), RangeError);
  }
});

test('double reserve with balance 1: second throws', () => {
  const { credits, uid, admin } = setup();
  credits.grant({ userId: uid, amount: 1, actorId: admin });
  credits.reserve(uid);
  assert.throws(() => credits.reserve(uid), NoCreditsError);
  assert.equal(credits.balance(uid), 0);
});

test('totals sums absolute values by reason, and spent is reserves net of refunds', () => {
  const { credits, uid, admin } = setup();
  credits.grant({ userId: uid, amount: 5, actorId: admin });
  credits.remove({ userId: uid, amount: 1, actorId: admin });
  const e = credits.reserve(uid);
  credits.reserve(uid);
  credits.refund(uid, e);
  assert.deepEqual(credits.totals(), { granted: 5, removed: 1, spent: 1, refunded: 1 });
  assert.equal(credits.ledger(uid).length, 5);
});

test('attachAnalysis settles the reserve, and deleting the result keeps it settled', () => {
  const { db, credits, uid, admin } = setup();
  credits.grant({ userId: uid, amount: 1, actorId: admin });
  const entry = credits.reserve(uid);
  const read = () => db.prepare('SELECT * FROM credit_ledger WHERE id = ?').get(entry);
  assert.equal(read().settled_at, null);
  const aid = insertAnalysis(db, uid);
  credits.attachAnalysis(entry, aid);
  assert.match(read().settled_at, /^\d{4}-\d\d-\d\dT/);
  db.prepare('DELETE FROM analyses WHERE id = ?').run(aid);
  assert.equal(read().analysis_id, null);
  assert.notEqual(read().settled_at, null);
  assert.deepEqual(credits.orphanedFrontReserves(), []);
});

test('orphanedFrontReserves lists only unsettled, unrefunded reserves with no job', () => {
  const { db, credits, uid, admin } = setup();
  credits.grant({ userId: uid, amount: 5, actorId: admin });
  const orphan = credits.reserve(uid);
  const settled = credits.reserve(uid);
  credits.attachAnalysis(settled, insertAnalysis(db, uid));
  const refunded = credits.reserve(uid);
  credits.refund(uid, refunded);
  const jobId = createJobsRepository(db).insert({ userId: uid, sampleType: 'urine' });
  credits.reserve(uid, { jobId });
  assert.deepEqual(credits.orphanedFrontReserves(), [{ id: orphan, user_id: uid }]);
});

test('attachAnalysis settles with the injected clock and reports whether a reserve matched', () => {
  const { db, credits, uid, admin } = setup();
  const fixed = createCreditsRepository(db, { now: () => new Date('2026-05-01T10:00:00.000Z') });
  credits.grant({ userId: uid, amount: 1, actorId: admin });
  const entry = credits.reserve(uid);
  const aid = insertAnalysis(db, uid);
  assert.equal(fixed.attachAnalysis(entry, aid), true);
  assert.equal(
    db.prepare('SELECT settled_at FROM credit_ledger WHERE id = ?').get(entry).settled_at,
    '2026-05-01T10:00:00.000Z',
  );
  assert.equal(fixed.attachAnalysis(9999, aid), false);
});

test('a settled reserve cannot be refunded and is no longer the job reserve', () => {
  const { db, credits, uid, admin } = setup();
  credits.grant({ userId: uid, amount: 1, actorId: admin });
  const jobs = createJobsRepository(db);
  const jobId = jobs.insert({ userId: uid, sampleType: 'urine' });
  jobs.setRunning(jobId);
  const entry = credits.reserve(uid, { jobId });
  assert.equal(credits.reserveEntryForJob(jobId), entry);
  credits.attachAnalysis(entry, insertAnalysis(db, uid));
  assert.equal(credits.reserveEntryForJob(jobId), null, 'a settled reserve holds no refundable credit');
  assert.throws(() => credits.refund(uid, entry), /is settled/);
  assert.equal(credits.balance(uid), 0);
  assert.equal(credits.ledger(uid).filter((e) => e.reason === 'refund').length, 0);
});

test("a refund gives back the reserve's own amount", () => {
  const { db, credits, uid, admin } = setup();
  credits.grant({ userId: uid, amount: 5, actorId: admin });
  const entry = Number(
    db.prepare("INSERT INTO credit_ledger (user_id, delta, reason) VALUES (?, -2, 'reserve')").run(uid).lastInsertRowid,
  );
  assert.equal(credits.balance(uid), 3);
  const rid = credits.refund(uid, entry);
  assert.equal(db.prepare('SELECT delta FROM credit_ledger WHERE id = ?').get(rid).delta, 2);
  assert.equal(credits.balance(uid), 5);
});

test('each ledger write stores its fields in the right columns', () => {
  const { db, credits, uid, admin } = setup();
  const columns = (id) =>
    db
      .prepare(
        'SELECT user_id, delta, reason, actor_id, analysis_id, job_id, note, refund_of FROM credit_ledger WHERE id = ?',
      )
      .get(id);
  const expected = (fields) => ({
    actor_id: null,
    analysis_id: null,
    job_id: null,
    note: null,
    refund_of: null,
    ...fields,
  });

  const granted = credits.grant({ userId: uid, amount: 3, actorId: admin, note: 'welcome' });
  assert.deepEqual(
    columns(granted),
    expected({ user_id: uid, delta: 3, reason: LEDGER_REASON.grant, actor_id: admin, note: 'welcome' }),
  );
  const plainGrant = credits.grant({ userId: uid, amount: 1 });
  assert.deepEqual(columns(plainGrant), expected({ user_id: uid, delta: 1, reason: LEDGER_REASON.grant }));

  const jobs = createJobsRepository(db);
  const jobId = jobs.insert({ userId: uid, sampleType: 'urine' });
  const reserve = credits.reserve(uid, { jobId });
  assert.deepEqual(
    columns(reserve),
    expected({ user_id: uid, delta: -1, reason: LEDGER_REASON.reserve, job_id: jobId }),
  );
  const refund = credits.refund(uid, reserve);
  assert.deepEqual(
    columns(refund),
    expected({ user_id: uid, delta: 1, reason: LEDGER_REASON.refund, job_id: jobId, refund_of: reserve }),
  );

  credits.remove({ userId: uid, amount: 2, actorId: admin, note: 'cleanup' });
  const removed = db.prepare('SELECT id FROM credit_ledger WHERE reason = ?').get(LEDGER_REASON.remove).id;
  assert.deepEqual(
    columns(removed),
    expected({ user_id: uid, delta: -2, reason: LEDGER_REASON.remove, actor_id: admin, note: 'cleanup' }),
  );
});
