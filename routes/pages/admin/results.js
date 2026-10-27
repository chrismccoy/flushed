import { Router } from 'express';
import { ADMIN_ROUTES, PATHS, PATH_TO } from '../../../config/paths.js';
import { CATEGORIES, categoryLabel, sampleTypeOr } from '../../../domain/categories.js';
import { DELETED_USER, formatUtc } from '../../format.js';
import { toResultView } from '../../../domain/result-view.js';
import { noticeFor, positiveInt } from '../../../lib/params.js';
import { notFound, renderInShell, seeOther, useIdParam, withFormErrors } from '../../respond.js';
import { listPage } from '../../list-page.js';
import { MAX_REVIEW_NOTE } from '../../../domain/limits.js';

const NOTICES = { reviewed: 'Review saved.', trashed: 'Moved to Trash.' };

export function createAdminResultsRouter({ resultsService, usersService, reviewService, effectiveConfigService }) {
  const ownerName = (userId) => usersService.byId(userId)?.display_name ?? DELETED_USER;

  const router = Router();
  useIdParam(router);

  router.get(ADMIN_ROUTES.results, (req, res) => {
    const sampleType = sampleTypeOr(req.query.sample_type);
    const userId = positiveInt(req.query.user_id);
    const { rows: shown, olderUrl } = listPage(req, effectiveConfigService, {
      path: PATHS.admin.results,
      params: { sample_type: sampleType, user_id: userId },
      fetch: ({ beforeId, limit }) => resultsService.all({ sampleType, userId: userId ?? undefined, beforeId, limit }),
    });
    const names = new Map();
    const nameOf = (id) => {
      if (!names.has(id)) names.set(id, ownerName(id));
      return names.get(id);
    };
    renderInShell(res, 'pages/admin/results', {
      title: 'Results',
      rows: shown.map((row) => ({
        id: row.id,
        when: formatUtc(row.created_at),
        owner: nameOf(row.user_id),
        sampleType: row.sample_type,
        label: categoryLabel(row.classification),
        confidence: row.confidence,
        imageQuality: row.image_quality,
        reviewed: Boolean(row.reviewed_at),
      })),
      sampleType,
      userId,
      olderUrl,
      notice: noticeFor(NOTICES, req.query.notice),
    });
  });

  function renderDetail(req, res, row, { status = 200, error = null, form = null } = {}) {
    const values = form ?? {
      reference_label: row.reference_label ?? '',
      reviewer_correct: row.reviewer_correct === null ? '' : String(row.reviewer_correct),
      reviewer_note: row.reviewer_note ?? '',
    };
    return renderInShell(res.status(status), 'pages/admin/result', {
      title: 'Result',
      result: toResultView(row),
      when: formatUtc(row.created_at),
      owner: ownerName(row.user_id),
      labels: CATEGORIES[row.sample_type],
      maxNote: MAX_REVIEW_NOTE,
      notice: noticeFor(NOTICES, req.query.notice),
      error,
      form: values,
      notSet: values.reviewer_correct !== 'true' && values.reviewer_correct !== 'false',
    });
  }

  const loadRow = (req) => resultsService.byId(req.idParam);

  router.get(`${ADMIN_ROUTES.results}/:id`, (req, res) => {
    const row = loadRow(req);
    if (!row) return notFound(res);
    return renderDetail(req, res, row);
  });

  router.post(`${ADMIN_ROUTES.results}/:id/review`, (req, res) => {
    const row = loadRow(req);
    if (!row) return notFound(res);
    const body = req.body ?? {};
    const form = {
      reference_label: typeof body.reference_label === 'string' ? body.reference_label : '',
      reviewer_correct: typeof body.reviewer_correct === 'string' ? body.reviewer_correct : '',
      reviewer_note: typeof body.reviewer_note === 'string' ? body.reviewer_note : '',
    };
    return withFormErrors(
      res,
      () => {
        reviewService.review(row.id, form);
        return seeOther(res, `${PATH_TO.adminResult(row.id)}?notice=reviewed`);
      },
      (message) => renderDetail(req, res, row, { status: 400, error: message, form }),
    );
  });

  router.post(`${ADMIN_ROUTES.results}/:id/delete`, (req, res) => {
    const row = loadRow(req);
    if (!row || !resultsService.trashAsAdmin(row.id)) return notFound(res);
    return seeOther(res, `${PATHS.admin.results}?notice=trashed`);
  });

  return router;
}
