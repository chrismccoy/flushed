import { Router } from 'express';
import { DEFAULT_SAMPLE_TYPE, sampleTypeOr } from '../../domain/categories.js';
import { formatUtc } from '../format.js';
import { toListRow } from '../list-page.js';
import { analyzeLimit, prepareUpload, publicUploadError, uploadSingle } from '../upload.js';
import { UPLOAD_PATHS } from '../upload-paths.js';
import { renderInShell, seeOther } from '../respond.js';
import { toMb } from '../../lib/size.js';
import { PATHS, PATH_TO } from '../../config/paths.js';

const RECENT_RESULTS_SHOWN = 5;

export function createDashboardRouter({
  maxUploadBytes,
  resultsService,
  queueService,
  jobsService,
  logger,
  analyzeLimiter,
}) {
  const router = Router();
  const pickType = (req) => sampleTypeOr(req.body?.sample_type, DEFAULT_SAMPLE_TYPE);
  const maxMb = toMb(maxUploadBytes);

  router.get(PATHS.dashboard, (req, res) => {
    const recent = resultsService.forUser(req.user.id, { limit: RECENT_RESULTS_SHOWN }).map((row) => toListRow(row));
    const active = jobsService.activeForUser(req.user.id).map((job) => ({
      id: job.id,
      sampleType: job.sample_type,
      status: job.status,
      when: formatUtc(job.created_at),
    }));
    renderInShell(res, 'pages/dashboard', {
      title: 'Dashboard',
      recent,
      recentShown: RECENT_RESULTS_SHOWN,
      active,
    });
  });

  function renderUpload(req, res, { status = 200, error = null, sampleType = DEFAULT_SAMPLE_TYPE } = {}) {
    return renderInShell(res.status(status), 'pages/dashboard-analyze', {
      title: 'Queue upload',
      sampleType,
      maxMb,
      maxBytes: maxUploadBytes,
      error,
      modules: ['queue-upload'],
    });
  }

  router.get(UPLOAD_PATHS.queue, (req, res) => renderUpload(req, res));

  async function queueUpload(req, res) {
    const sampleType = pickType(req);
    try {
      const prepared = await prepareUpload(req);
      const jobId = queueService.enqueue({ user: req.user, sampleType: prepared.sampleType, jpeg: prepared.jpeg });
      return seeOther(res, PATH_TO.job(jobId));
    } catch (error) {
      const { status, message } = publicUploadError(error, logger, 'queue upload failed');
      return renderUpload(req, res, { status, error: message, sampleType });
    }
  }

  router.post(
    UPLOAD_PATHS.queue,
    analyzeLimit(analyzeLimiter, (req, res, text) =>
      renderUpload(req, res, { status: 429, error: text, sampleType: pickType(req) }),
    ),
    uploadSingle(maxUploadBytes),
    queueUpload,
  );

  return router;
}
