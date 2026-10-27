import { Router } from 'express';
import { ADMIN_ROUTES, PATHS } from '../../../config/paths.js';
import { formatUtc } from '../../format.js';
import { noticeFor, positiveInt } from '../../../lib/params.js';
import { noStore, notFound, renderInShell, seeOther, useIdParam, withFormErrors } from '../../respond.js';
import { inviteUrl } from '../../links.js';
import { createShownOnce } from '../../shown-once.js';
import { INVITE_DAYS, MAX_INVITE_LABEL } from '../../../domain/limits.js';
import { ADMIN, USER } from '../../../domain/roles.js';

const NOTICES = {
  revoked: 'Invite revoked.',
  not_pending: 'That invite is no longer pending, so there was nothing to revoke.',
};
const INVITE_STATUS_TONES = Object.freeze({ pending: 'green', used: 'amber', expired: 'red', revoked: 'red' });

export function createAdminInvitesRouter({ publicUrl, canCopyLinks, invitesService }) {
  const router = Router();
  useIdParam(router);
  const shownOnce = createShownOnce();

  function render(req, res, { status = 200, error = null, link = null, form = {} } = {}) {
    const rows = invitesService.list().map((row) => {
      const token = row.copyToken;
      return {
        id: row.id,
        label: row.label,
        role: row.role,
        status: row.status,
        tone: INVITE_STATUS_TONES[row.status],
        created: formatUtc(row.created_at),
        expires: formatUtc(row.expires_at),
        url: token ? inviteUrl(publicUrl, req, token) : null,
      };
    });
    if (rows.some((row) => row.url)) noStore(res);
    return renderInShell(res.status(status), 'pages/admin/invites', {
      title: 'Invites',
      invites: rows,
      canCopy: canCopyLinks,
      inviteDays: INVITE_DAYS,
      maxLabel: MAX_INVITE_LABEL,
      notice: noticeFor(NOTICES, req.query.notice),
      error,
      link,
      form: { role: form.role === ADMIN ? ADMIN : USER, label: form.label ?? '' },
    });
  }

  router.get(ADMIN_ROUTES.invites, (req, res) => {
    const createdId = positiveInt(req.query.created);
    const created = createdId ? shownOnce.take(req, `invite:${createdId}`) : null;
    if (!created) return render(req, res);
    noStore(res);
    return render(req, res, {
      link: { url: inviteUrl(publicUrl, req, created.token), kind: 'invite', expires: formatUtc(created.expiresAt) },
    });
  });

  router.post(ADMIN_ROUTES.invites, (req, res) => {
    const role = String(req.body?.role ?? USER);
    const label = String(req.body?.label ?? '').trim();
    return withFormErrors(
      res,
      () => {
        const { id, token, expiresAt } = invitesService.create({ role, label, createdBy: req.user.id });
        shownOnce.put(req, `invite:${id}`, { token, expiresAt });
        return seeOther(res, `${PATHS.admin.invites}?created=${id}`);
      },
      (message) => render(req, res, { status: 400, error: message, form: { role, label } }),
    );
  });

  router.post(`${ADMIN_ROUTES.invites}/:id/revoke`, (req, res) => {
    if (invitesService.revoke(req.idParam)) return seeOther(res, `${PATHS.admin.invites}?notice=revoked`);
    if (!invitesService.exists(req.idParam)) return notFound(res);
    return seeOther(res, `${PATHS.admin.invites}?notice=not_pending`);
  });

  return router;
}
