import { Router } from 'express';
import { toResultView } from '../../domain/result-view.js';
import { NO_CREDITS_MESSAGE } from '../../lib/errors.js';
import { analyzeLimit, prepareUpload, publicUploadError, uploadSingle } from '../upload.js';
import { jsonError, renderPublic, renderToString } from '../respond.js';
import { UPLOAD_PATHS } from '../upload-paths.js';
import { toMb } from '../../lib/size.js';
import { isAdmin } from '../../domain/roles.js';
import { plural } from '../../lib/plural.js';
import { canAfford } from '../../domain/credits.js';
import { PATHS } from '../../config/paths.js';

const RESULT_SAVED_MESSAGE =
  'Your photo was analyzed and the result was saved, but it could not be shown here. Open History to see it.';

export function createFrontRouter({ maxUploadBytes, analysisService, creditsService, analyzeLimiter, logger }) {
  const router = Router();

  router.get(PATHS.front, (req, res) => {
    const blocked = !isAdmin(req.user) && !canAfford(res.locals.balance);
    renderPublic(
      res,
      'pages/front',
      {
        title: 'Analyze',
        blocked,
        noCreditsMessage: NO_CREDITS_MESSAGE,
        maxMb: toMb(maxUploadBytes),
        maxBytes: maxUploadBytes,
        result: null,
        modules: ['upload'],
      },
      { front: true },
    );
  });

  function balanceFields(user) {
    if (isAdmin(user)) return { balance: null, balanceLabel: null, noCredits: false };
    const balance = creditsService.balance(user.id);
    return { balance, balanceLabel: plural(balance, 'credit'), noCredits: !canAfford(balance) };
  }

  async function replySaved(res, row, user) {
    let balance = {};
    let result;
    try {
      balance = balanceFields(user);
      result = toResultView(row);
      const html = await renderToString(res, 'partials/result', { result });
      return res.status(200).json({ html, result, ...balance });
    } catch (replyError) {
      logger.error('saved result reply failed', { name: replyError?.name, analysisId: row.id });
      return res.status(200).json({ html: null, result, ...balance, error: RESULT_SAVED_MESSAGE });
    }
  }

  async function analyzeNow(req, res) {
    const user = req.user;
    try {
      const { sampleType, jpeg } = await prepareUpload(req);
      const row = await analysisService.analyzeNow({ user, sampleType, jpeg, source: 'front' });
      return await replySaved(res, row, user);
    } catch (error) {
      const { status, message } = publicUploadError(error, logger, 'analyze failed');
      return jsonError(res, status, message);
    }
  }

  router.post(UPLOAD_PATHS.front, analyzeLimit(analyzeLimiter), uploadSingle(maxUploadBytes), analyzeNow);

  return router;
}
