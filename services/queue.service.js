import { ANALYSIS_FAILED_MESSAGE, AppError, QueueFullError, toPublicError } from '../lib/errors.js';
import { isActiveJob, JOB_STATUS } from '../domain/jobs.js';

const RESTART_MESSAGE = 'Interrupted by restart.';
const RESTART_REFUNDED_MESSAGE = 'Interrupted by restart; credit refunded.';
const CANCELLED_MESSAGE = 'Cancelled because the account is no longer active.';



export function createQueueService({ db, analysisService, jobs, users, credits, config, logger }) {
  const { maxTotal, maxPerUser, concurrency } = config.queue;
  const jobPayloads = new Map();
  let active = 0;
  let idleWaiters = [];

  const enqueueTx = db.transaction((user, sampleType) => {
    if (jobs.countActive() >= maxTotal || jobs.countActiveForUser(user.id) >= maxPerUser) {
      throw new QueueFullError();
    }
    const jobId = jobs.insert({ userId: user.id, sampleType });
    const reservation = analysisService.reserve(user, { jobId });
    return { jobId, reservation };
  });

  const failAndRefundTx = db.transaction((rows, message, refundedMessage = message) => {
    for (const row of rows) {
      const entryId = credits.reserveEntryForJob(row.id);
      jobs.setFailed(row.id, entryId === null ? message : refundedMessage);
      if (entryId !== null) credits.refund(row.user_id, entryId);
    }
  });

  function notifyIdleWaiters() {
    if (jobPayloads.size > 0) return;
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiters) resolve();
  }

  function linkSavedAnalysis(job, analysisId) {
    const owner = users.byId(job.user_id);
    if (!owner || owner.disabled) {
      throw new AppError(`owner of job ${job.id} is no longer active`, { publicMessage: CANCELLED_MESSAGE });
    }
    if (!jobs.setAnalysis(job.id, analysisId)) throw new Error(`job ${job.id} is no longer active`);
  }

  async function runJob(job, user, entry) {
    let analysis;
    try {
      analysis = await analysisService.run({
        user,
        sampleType: job.sample_type,
        jpeg: entry.jpeg,
        source: 'queue',
        reservation: entry.reservation,
        onSave: (analysisId) => linkSavedAnalysis(job, analysisId),
      });
    } catch (err) {
      logger?.warn?.('queued analysis failed', { jobId: job.id, error: err?.name });
      if (!jobs.byId(job.id)) return;
      failAndRefundTx([job], toPublicError(err, ANALYSIS_FAILED_MESSAGE).message);
      return;
    }
    jobs.setDone(job.id, analysis.id);
  }

  function settleAfterError(jobId) {
    const job = jobs.byId(jobId);
    if (!job || !isActiveJob(job)) return;
    if (job.analysis_id !== null) jobs.setDone(job.id, job.analysis_id);
    else failAndRefundTx([job], ANALYSIS_FAILED_MESSAGE);
  }

  async function runQueuedJob(jobId, entry) {
    try {
      const job = jobs.byId(jobId);
      if (!job || job.status !== JOB_STATUS.pending) return;
      const user = users.byId(job.user_id);
      if (!user || user.disabled) {
        failAndRefundTx([job], CANCELLED_MESSAGE);
        return;
      }
      if (!jobs.setRunning(jobId)) return;
      await runJob(job, user, entry);
    } catch (err) {
      logger?.error?.('queue worker error', { jobId, error: err?.name });
      try {
        settleAfterError(jobId);
      } catch (settleErr) {
        logger?.error?.('queue worker could not settle job', { jobId, error: settleErr?.name });
      }
    } finally {
      jobPayloads.delete(jobId);
      active -= 1;
      notifyIdleWaiters();
      setImmediate(startPending);
    }
  }

  function startPending() {
    for (const [jobId, entry] of jobPayloads) {
      if (active >= concurrency) return;
      if (entry.started) continue;
      entry.started = true;
      active += 1;
      runQueuedJob(jobId, entry);
    }
  }

  return {
    enqueue({ user, sampleType, jpeg }) {
      const { jobId, reservation } = enqueueTx(user, sampleType);
      jobPayloads.set(jobId, { userId: user.id, jpeg, reservation, started: false });
      setImmediate(startPending);
      return jobId;
    },
    startPending,
    recover() {
      const lost = [];
      let finished = 0;
      db.transaction(() => {
        for (const row of jobs.unfinished()) {
          const analysisId = row.analysis_id ?? credits.savedAnalysisForJob(row.id);
          if (analysisId === null) lost.push(row);
          else if (jobs.setDone(row.id, analysisId)) finished += 1;
        }
        failAndRefundTx(lost, RESTART_MESSAGE, RESTART_REFUNDED_MESSAGE);
      })();
      if (finished) logger?.warn?.('finished jobs whose result was saved before a restart', { count: finished });
      if (lost.length) logger?.warn?.('failed jobs interrupted by restart', { count: lost.length });
      return lost.length;
    },
    dropForUser(userId) {
      const rows = [];
      for (const [jobId, entry] of jobPayloads) {
        if (entry.userId !== userId || entry.started) continue;
        jobPayloads.delete(jobId);
        const job = jobs.byId(jobId);
        if (job && job.status === JOB_STATUS.pending) rows.push(job);
      }
      failAndRefundTx(rows, CANCELLED_MESSAGE);
      notifyIdleWaiters();
    },
    idle() {
      if (jobPayloads.size === 0) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.push(resolve));
    },
    size: () => jobPayloads.size,
  };
}
