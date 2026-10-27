import { Router } from 'express';
import { ADMIN_ROUTES, PATHS } from '../../../config/paths.js';
import { categoryLabel } from '../../../domain/categories.js';
import { formatUtc } from '../../format.js';
import { noticeFor } from '../../../lib/params.js';
import { noStore, notFound, renderInShell, seeOther, useIdParam } from '../../respond.js';
import { listPage } from '../../list-page.js';
import { shareUrl } from '../../links.js';

const NOTICES = { revoked: 'Share link revoked.' };

const USER_AGENT_SHOWN = 120;
const CLICKS_NOTE = 'Click counts are approximate: link previews and known bots are skipped.';

function statusOf(row) {
  if (row.deleted_at) return { text: 'Paused: in Trash', tone: 'amber' };
  if (row.owner_disabled) return { text: 'Paused: owner disabled', tone: 'amber' };
  return { text: 'Live', tone: 'green' };
}

export function createAdminSharesRouter({ publicUrl, sharesService, settingsService, effectiveConfigService }) {
  const router = Router();
  useIdParam(router);

  const toShareView = (req, row) => ({
    id: row.id,
    owner: row.owner_name,
    result: `${row.sample_type} · ${categoryLabel(row.classification)}`,
    shared: formatUtc(row.created_at),
    clicks: row.view_count,
    lastOpened: row.last_viewed_at ? formatUtc(row.last_viewed_at) : 'Never',
    status: statusOf(row),
    url: row.token ? shareUrl(publicUrl, req, row.token) : null,
  });

  router.get(ADMIN_ROUTES.shares, (req, res) => {
    const { rows: shown, olderUrl } = listPage(req, effectiveConfigService, {
      path: PATHS.admin.shares,
      fetch: ({ beforeId, limit }) => sharesService.listLive({ beforeId, limit }),
    });
    noStore(res);
    renderInShell(res, 'pages/admin/shares', {
      title: 'Shared links',
      rows: shown.map((row) => toShareView(req, row)),
      sharingOn: settingsService.publicSharingOn(),
      olderUrl,
      notice: noticeFor(NOTICES, req.query.notice),
      clicksNote: CLICKS_NOTE,
    });
  });

  router.get(`${ADMIN_ROUTES.shares}/:id`, (req, res) => {
    const found = sharesService.detail(req.idParam);
    if (!found) return notFound(res);
    const { share, views } = found;
    noStore(res);
    return renderInShell(res, 'pages/admin/share', {
      title: 'Shared link',
      share: { ...toShareView(req, share), analysisId: share.analysis_id, ownerEmail: share.owner_email },
      views: views.map((view) => ({
        when: formatUtc(view.viewed_at),
        ip: view.ip ?? '',
        userAgent: (view.user_agent ?? '').slice(0, USER_AGENT_SHOWN),
      })),
      sharingOn: settingsService.publicSharingOn(),
      clicksNote: CLICKS_NOTE,
    });
  });

  router.post(`${ADMIN_ROUTES.shares}/:id/revoke`, (req, res) => {
    if (!sharesService.revoke(req.idParam, req.user.id)) return notFound(res);
    return seeOther(res, `${PATHS.admin.shares}?notice=revoked`);
  });

  return router;
}
