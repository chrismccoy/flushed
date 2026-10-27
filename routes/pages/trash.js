import { Router } from 'express';
import { formatUtc, purgeDate } from '../format.js';
import { noticeFor } from '../../lib/params.js';
import { notFound, renderInShell, seeOther, useIdParam } from '../respond.js';
import { listPage, toListRow } from '../list-page.js';
import { PATHS, PATH_TO } from '../../config/paths.js';

const NOTICES = {
  restored: 'Result restored.',
  purged: 'Result deleted forever.',
  emptied: 'Trash emptied.',
};

export function createTrashRouter({ retentionDays, resultsService, sharesService, effectiveConfigService }) {
  const router = Router();
  useIdParam(router);

  router.get(PATHS.trash, (req, res) => {
    const { rows: shown, olderUrl } = listPage(req, effectiveConfigService, {
      path: PATHS.trash,
      fetch: ({ beforeId, limit }) => resultsService.trashedForUser(req.user.id, { beforeId, limit }),
    });
    const liveAnalysisIds = sharesService.liveAnalysisIds(req.user.id);
    renderInShell(
      res,
      'pages/trash',
      {
        title: 'Trash',
        rows: shown.map((row) => ({
          ...toListRow(row, { sharedIds: liveAnalysisIds }),
          trashedWhen: formatUtc(row.deleted_at),
          purgeOn: purgeDate(row.deleted_at, retentionDays),
        })),
        retentionDays,
        olderUrl,
        notice: noticeFor(NOTICES, req.query.notice),
      },
      { actions: 'partials/head-actions/trash' },
    );
  });

  router.post(PATH_TO.trashEmpty(), (req, res) => {
    resultsService.emptyTrash(req.user.id);
    return seeOther(res, `${PATHS.trash}?notice=emptied`);
  });

  router.post(PATH_TO.trashItem(':id', 'restore'), (req, res) => {
    if (!resultsService.restoreOwned(req.idParam, req.user.id)) return notFound(res);
    return seeOther(res, `${PATHS.trash}?notice=restored`);
  });

  router.post(PATH_TO.trashItem(':id', 'purge'), (req, res) => {
    if (!resultsService.purgeOwned(req.idParam, req.user.id)) return notFound(res);
    return seeOther(res, `${PATHS.trash}?notice=purged`);
  });

  return router;
}
