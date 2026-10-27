import { Router } from 'express';
import { sampleTypeOr } from '../../domain/categories.js';
import { formatUtc } from '../format.js';
import { toResultView } from '../../domain/result-view.js';
import { noticeFor } from '../../lib/params.js';
import { SharingOffError } from '../../lib/errors.js';
import { noStore, notFound, renderInShell, seeOther, useIdParam, withFormErrors } from '../respond.js';
import { listPage, toListRow } from '../list-page.js';
import { shareUrl } from '../links.js';
import { PATHS, PATH_TO } from '../../config/paths.js';

const NOTICES = {
  trashed: 'Moved to Trash.',
  shared: 'Share link created.',
  unshared: 'Share link revoked.',
  already_unshared: 'This share link was already revoked.',
};
const NOTICE_LINKS = { trashed: { href: PATHS.trash, label: 'Open Trash' } };

export function createHistoryRouter({
  publicUrl,
  resultsService,
  sharesService,
  settingsService,
  effectiveConfigService,
}) {
  const router = Router();
  useIdParam(router);

  router.get(PATHS.history, (req, res) => {
    const sampleType = sampleTypeOr(req.query.sample_type);
    const { rows: shown, olderUrl } = listPage(req, effectiveConfigService, {
      path: PATHS.history,
      params: { sample_type: sampleType },
      fetch: ({ beforeId, limit }) => resultsService.forUser(req.user.id, { sampleType, beforeId, limit }),
    });
    const liveAnalysisIds = sharesService.liveAnalysisIds(req.user.id);
    renderInShell(res, 'pages/history', {
      title: 'History',
      rows: shown.map((row) => toListRow(row, { sharedIds: liveAnalysisIds })),
      sampleType,
      olderUrl,
      notice: noticeFor(NOTICES, req.query.notice),
      noticeLink: noticeFor(NOTICE_LINKS, req.query.notice),
    });
  });

  function ownedRow(req) {
    const row = resultsService.byId(req.idParam);
    return row && row.user_id === req.user.id ? row : null;
  }

  function shareView(req, analysisId) {
    const link = sharesService.linkFor(req.user.id, analysisId);
    if (!link) return null;
    const url = link.token ? shareUrl(publicUrl, req, link.token) : null;
    return { url, createdAt: formatUtc(link.createdAt), reshowable: url !== null };
  }

  function renderDetail(req, res, row, extra = {}) {
    const share = shareView(req, row.id);
    if (share) noStore(res);
    renderInShell(
      res,
      'pages/history-detail',
      {
        title: 'Result',
        result: toResultView(row),
        when: formatUtc(row.created_at),
        share,
        sharingOn: settingsService.publicSharingOn(),
        notice: noticeFor(NOTICES, req.query.notice),
        ...extra,
      },
      { actions: 'partials/head-actions/history-detail' },
    );
  }

  router.get(PATH_TO.historyItem(':id'), (req, res) => {
    const row = ownedRow(req);
    if (!row) return notFound(res);
    return renderDetail(req, res, row);
  });

  router.post(PATH_TO.historyItem(':id', 'share'), (req, res) => {
    const row = ownedRow(req);
    if (!row) return notFound(res);
    return withFormErrors(
      res,
      () => {
        sharesService.share(req.user.id, row.id);
        return seeOther(res, `${PATH_TO.historyItem(row.id)}?notice=shared`);
      },
      (message, error) => renderDetail(req, res.status(error.publicStatus), row, { error: message }),
      { also: [SharingOffError] },
    );
  });

  router.post(PATH_TO.historyItem(':id', 'unshare'), (req, res) => {
    const row = ownedRow(req);
    if (!row) return notFound(res);
    const notice = sharesService.revokeOwn(req.user.id, row.id) ? 'unshared' : 'already_unshared';
    return seeOther(res, `${PATH_TO.historyItem(row.id)}?notice=${notice}`);
  });

  router.post(PATH_TO.historyItem(':id', 'delete'), (req, res) => {
    const row = ownedRow(req);
    if (!row || !resultsService.trashOwned(row.id, req.user.id)) return notFound(res);
    return seeOther(res, `${PATHS.history}?notice=trashed`);
  });

  return router;
}
