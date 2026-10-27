import { Router } from 'express';
import { ADMIN_ROUTES } from '../../../config/paths.js';
import { DEFAULT_SAMPLE_TYPE, sampleTypeOr } from '../../../domain/categories.js';
import { metricsFor } from '../../../domain/evaluation.js';
import { promptPairLabel } from '../../../domain/prompt-pairs.js';
import { renderInShell } from '../../respond.js';

export function createAdminEvaluationRouter({ reviewService }) {
  const router = Router();

  router.get(ADMIN_ROUTES.evaluation, (req, res) => {
    const sampleType = sampleTypeOr(req.query.sample_type, DEFAULT_SAMPLE_TYPE);
    const knownPairs = reviewService.promptPairs(sampleType);
    const pair = typeof req.query.pair === 'string' && knownPairs.includes(req.query.pair) ? req.query.pair : '';
    const rows = reviewService.evaluationRows({ sampleType, promptPair: pair || undefined });
    const metrics = metricsFor(sampleType, rows);
    renderInShell(res, 'pages/admin/evaluation', {
      title: 'Evaluation',
      sampleType,
      pair,
      pairs: knownPairs.map((value) => ({ value, label: promptPairLabel(value) })),
      metrics,
      classes: Object.keys(metrics.confusion_matrix),
    });
  });

  return router;
}
