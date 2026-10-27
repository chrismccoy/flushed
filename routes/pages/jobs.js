import { Router } from 'express';
import { toResultView } from '../../domain/result-view.js';
import { notFound, renderInShell, useIdParam } from '../respond.js';
import { JOB_STATUS, isActiveJob } from '../../domain/jobs.js';
import { PATH_TO } from '../../config/paths.js';

const REFRESH_SECONDS = 3;

export function createJobsRouter({ jobsService, resultsService }) {
  const router = Router();
  useIdParam(router);

  function resultFor(job, userId) {
    if (job.status !== JOB_STATUS.done || !job.analysis_id) return { result: null, inTrash: false };
    const row = resultsService.byIdIncludingTrashed(job.analysis_id);
    if (!row || row.user_id !== userId) return { result: null, inTrash: false };
    if (row.deleted_at) return { result: null, inTrash: true };
    return { result: toResultView(row), inTrash: false };
  }

  router.get(PATH_TO.job(':id'), (req, res) => {
    const job = jobsService.byIdForUser(req.idParam, req.user.id);
    if (!job) return notFound(res);

    const waiting = isActiveJob(job);
    const { result, inTrash } = resultFor(job, req.user.id);
    return renderInShell(res, 'pages/job', {
      title: 'Analysis',
      job,
      waiting,
      running: job.status === JOB_STATUS.running,
      done: job.status === JOB_STATUS.done,
      refreshSeconds: waiting ? REFRESH_SECONDS : null,
      result,
      inTrash,
    });
  });

  return router;
}
