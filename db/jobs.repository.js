import { ACTIVE_JOB_STATUSES, JOB_STATUS } from '../domain/jobs.js';
import { nowIso, systemNow } from '../lib/time.js';

const ACTIVE = `status IN (${ACTIVE_JOB_STATUSES.map((s) => `'${s}'`).join(', ')})`;


export function createJobsRepository(db, { now = systemNow } = {}) {
  const insertStmt = db.prepare(
    `INSERT INTO jobs (user_id, sample_type, status) VALUES (?, ?, '${JOB_STATUS.pending}')`,
  );
  const byIdStmt = db.prepare('SELECT * FROM jobs WHERE id = ?');
  const byIdForUserStmt = db.prepare('SELECT * FROM jobs WHERE id = ? AND user_id = ?');
  const setRunningStmt = db.prepare(
    `UPDATE jobs SET status = '${JOB_STATUS.running}', started_at = ? WHERE id = ? AND status = '${JOB_STATUS.pending}'`,
  );
  const setAnalysisStmt = db.prepare(`UPDATE jobs SET analysis_id = ? WHERE id = ? AND ${ACTIVE}`);
  const setDoneStmt = db.prepare(
    `UPDATE jobs SET status = '${JOB_STATUS.done}', analysis_id = ?, finished_at = ? WHERE id = ? AND ${ACTIVE}`,
  );
  const setFailedStmt = db.prepare(
    `UPDATE jobs SET status = '${JOB_STATUS.failed}', error = ?, finished_at = ? WHERE id = ? AND ${ACTIVE}`,
  );
  const countActiveStmt = db.prepare(`SELECT COUNT(*) AS c FROM jobs WHERE ${ACTIVE}`);
  const countActiveForUserStmt = db.prepare(`SELECT COUNT(*) AS c FROM jobs WHERE user_id = ? AND ${ACTIVE}`);
  const countFailedStmt = db.prepare(`SELECT COUNT(*) AS c FROM jobs WHERE status = '${JOB_STATUS.failed}'`);
  const unfinishedStmt = db.prepare(`SELECT * FROM jobs WHERE ${ACTIVE} ORDER BY id`);
  const activeForUserStmt = db.prepare(`SELECT * FROM jobs WHERE user_id = ? AND ${ACTIVE} ORDER BY id`);

  return {
    insert: ({ userId, sampleType }) => Number(insertStmt.run(userId, sampleType).lastInsertRowid),
    byId: (id) => byIdStmt.get(id) ?? null,
    byIdForUser: (id, userId) => byIdForUserStmt.get(id, userId) ?? null,
    setRunning: (id) => setRunningStmt.run(nowIso(now), id).changes === 1,
    setAnalysis: (id, analysisId) => setAnalysisStmt.run(analysisId, id).changes === 1,
    setDone: (id, analysisId) => setDoneStmt.run(analysisId, nowIso(now), id).changes === 1,
    setFailed: (id, error) => setFailedStmt.run(error, nowIso(now), id).changes === 1,
    countActive: () => countActiveStmt.get().c,
    countActiveForUser: (userId) => countActiveForUserStmt.get(userId).c,
    countFailed: () => countFailedStmt.get().c,
    unfinished: () => unfinishedStmt.all(),
    activeForUser: (userId) => activeForUserStmt.all(userId),
  };
}

