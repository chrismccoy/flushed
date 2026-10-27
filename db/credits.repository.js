import { NoCreditsError } from '../lib/errors.js';
import { CREDITS_PER_ANALYSIS, LEDGER_REASON, canAfford } from '../domain/credits.js';
import { nowIso, systemNow } from '../lib/time.js';

const isCount = (n) => Number.isInteger(n) && n >= 1;

function assertCount(n) {
  if (!isCount(n)) throw new RangeError(`credit amount must be a whole number of 1 or more, got ${n}`);
}


export function createCreditsRepository(db, { now = systemNow } = {}) {
  const NOT_REFUNDED = 'NOT EXISTS (SELECT 1 FROM credit_ledger f WHERE f.refund_of = r.id)';
  const balanceStmt = db.prepare('SELECT COALESCE(SUM(delta), 0) AS b FROM credit_ledger WHERE user_id = ?');
  const insertStmt = db.prepare(
    `INSERT INTO credit_ledger (user_id, delta, reason, actor_id, analysis_id, job_id, note, refund_of)
     VALUES (@userId, @delta, @reason, @actorId, @analysisId, @jobId, @note, @refundOf)`,
  );
  const entryStmt = db.prepare('SELECT * FROM credit_ledger WHERE id = ? AND user_id = ?');
  const refundedStmt = db.prepare('SELECT 1 FROM credit_ledger WHERE refund_of = ?');
  const reserveForJobStmt = db.prepare(
    `SELECT r.id FROM credit_ledger r
     WHERE r.job_id = ? AND r.reason = '${LEDGER_REASON.reserve}' AND r.settled_at IS NULL AND ${NOT_REFUNDED}`,
  );
  const savedForJobStmt = db.prepare(
    `SELECT r.analysis_id FROM credit_ledger r
     WHERE r.job_id = ? AND r.reason = '${LEDGER_REASON.reserve}' AND r.settled_at IS NOT NULL
       AND r.analysis_id IS NOT NULL`,
  );
  const attachStmt = db.prepare(
    `UPDATE credit_ledger SET analysis_id = ?, settled_at = ? WHERE id = ? AND reason = '${LEDGER_REASON.reserve}'`,
  );
  const orphanedStmt = db.prepare(
    `SELECT r.id, r.user_id FROM credit_ledger r
     WHERE r.reason = '${LEDGER_REASON.reserve}' AND r.job_id IS NULL AND r.settled_at IS NULL AND ${NOT_REFUNDED}
     ORDER BY r.id`,
  );
  const ledgerStmt = db.prepare(
    `SELECT l.*, a.display_name AS actor_name FROM credit_ledger l
     LEFT JOIN users a ON a.id = l.actor_id WHERE l.user_id = ? ORDER BY l.id`,
  );
  const balancesStmt = db.prepare('SELECT user_id, SUM(delta) AS b FROM credit_ledger GROUP BY user_id');
  const sumByReasonStmt = db.prepare('SELECT COALESCE(SUM(ABS(delta)), 0) AS s FROM credit_ledger WHERE reason = ?');
  const balance = (userId) => balanceStmt.get(userId).b;

  const addEntry = ({
    userId,
    delta,
    reason,
    actorId = null,
    analysisId = null,
    jobId = null,
    note = null,
    refundOf = null,
  }) => Number(insertStmt.run({ userId, delta, reason, actorId, analysisId, jobId, note, refundOf }).lastInsertRowid);

  const reserveTx = db.transaction((userId, jobId) => {
    if (!canAfford(balance(userId))) throw new NoCreditsError();
    return addEntry({ userId, delta: -CREDITS_PER_ANALYSIS, reason: LEDGER_REASON.reserve, jobId });
  });

  const removeTx = db.transaction((userId, n, actorId, note) => {
    const amount = Math.min(n, balance(userId));
    if (amount < 1) return 0;
    addEntry({ userId, delta: -amount, reason: LEDGER_REASON.remove, actorId, note });
    return amount;
  });

  const refundTx = db.transaction((userId, entryId) => {
    const entry = entryStmt.get(entryId, userId);
    if (!entry || entry.reason !== LEDGER_REASON.reserve)
      throw new Error(`credit entry ${entryId} is not a reserve of user ${userId}`);
    if (entry.settled_at) throw new Error(`credit entry ${entryId} is settled`);
    if (refundedStmt.get(entryId)) throw new Error(`credit entry ${entryId} was already refunded`);
    return addEntry({
      userId,
      delta: -entry.delta,
      reason: LEDGER_REASON.refund,
      analysisId: entry.analysis_id,
      jobId: entry.job_id,
      refundOf: entryId,
    });
  });

  return {
    balance,
    grant({ userId, amount, actorId, note }) {
      assertCount(amount);
      return addEntry({ userId, delta: amount, reason: LEDGER_REASON.grant, actorId, note });
    },
    remove({ userId, amount, actorId, note }) {
      assertCount(amount);
      return removeTx(userId, amount, actorId, note);
    },
    reserve: (userId, { jobId = null } = {}) => reserveTx.immediate(userId, jobId),
    refund: (userId, entryId) => refundTx(userId, entryId),
    reserveEntryForJob(jobId) {
      const row = reserveForJobStmt.get(jobId);
      return row ? row.id : null;
    },
    savedAnalysisForJob(jobId) {
      const row = savedForJobStmt.get(jobId);
      return row ? row.analysis_id : null;
    },
    attachAnalysis(entryId, analysisId) {
      return attachStmt.run(analysisId, nowIso(now), entryId).changes === 1;
    },
    orphanedFrontReserves: () => orphanedStmt.all(),
    ledger: (userId) => ledgerStmt.all(userId),
    balances: () => new Map(balancesStmt.all().map((row) => [row.user_id, row.b])),
    totals() {
      const sum = (reason) => sumByReasonStmt.get(reason).s;
      const refunded = sum(LEDGER_REASON.refund);
      return {
        granted: sum(LEDGER_REASON.grant),
        removed: sum(LEDGER_REASON.remove),
        spent: sum(LEDGER_REASON.reserve) - refunded,
        refunded,
      };
    },
  };
}


