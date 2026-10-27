import { Router } from 'express';
import { ADMIN_ROUTES, PATHS, PATH_TO } from '../../../config/paths.js';
import { formatUtc } from '../../format.js';
import { noticeFor } from '../../../lib/params.js';
import { noStore, notFound, renderInShell, seeOther, useIdParam, withFormErrors } from '../../respond.js';
import { resetUrl } from '../../links.js';
import { createShownOnce } from '../../shown-once.js';
import { MAX_CREDIT_AMOUNT, MAX_CREDIT_NOTE } from '../../../domain/credits.js';
import { OWN_ACCOUNT } from '../../../domain/accounts.js';
import { isAdmin } from '../../../domain/roles.js';
import { ENV_ADMIN_DELETE_MESSAGE } from '../../../domain/env-admin.js';

const NOTICES = {
  credits_granted: 'Credits granted.',
  credits_removed: 'Credits removed.',
  credits_emptied: 'Removed the credits that were left; the balance is now 0.',
  disabled: 'Account disabled.',
  enabled: 'Account enabled.',
  role: 'Role updated.',
  deleted: 'User deleted.',
};

export function accountStatus(disabled) {
  return disabled ? { text: 'Disabled', tone: 'red' } : { text: 'Active', tone: 'green' };
}

export function profileActions({ disabled, isSelf, managedByEnv }) {
  const managed = !managedByEnv;
  return {
    canResetLink: managed,
    canEnable: managed && Boolean(disabled),
    canDisable: managed && !disabled && !isSelf,
    canDelete: managed && !isSelf,
    canChangeRole: managed && !isSelf,
    ownAccountNote: managed && isSelf,
  };
}

export function createAdminUsersRouter({ publicUrl, creditsService, usersService, resetService }) {
  const router = Router();
  useIdParam(router);
  const shownOnce = createShownOnce();

  const ledgerFor = (userId) =>
    creditsService
      .ledger(userId)
      .reverse()
      .map((row) => ({
        when: formatUtc(row.created_at),
        delta: row.delta > 0 ? `+${row.delta}` : String(row.delta),
        reason: row.reason,
        actor: row.actor_name ?? '',
        note: row.note ?? '',
      }));

  function renderUser(req, res, target, { status = 200, error = null, link = null, form = {} } = {}) {
    const isSelf = target.id === req.user.id;
    const managedByEnv = usersService.isEnvAdmin(target);
    return renderInShell(res.status(status), 'pages/admin/user', {
      title: target.display_name,
      target,
      accountStatus: accountStatus(target.disabled),
      ...profileActions({ disabled: target.disabled, isSelf, managedByEnv }),
      targetBalance: creditsService.balance(target.id),
      ledger: ledgerFor(target.id),
      joined: formatUtc(target.created_at),
      notice: noticeFor(NOTICES, req.query.notice),
      error,
      link,
      form: { action: form.action === 'remove' ? 'remove' : 'grant', amount: form.amount ?? '', note: form.note ?? '' },
      maxAmount: MAX_CREDIT_AMOUNT,
      maxNote: MAX_CREDIT_NOTE,
    });
  }

  function loadTarget(req) {
    return usersService.byId(req.idParam);
  }

  function renderDeletePage(req, res, target, { status = 200, error = null } = {}) {
    return renderInShell(res.status(status), 'pages/admin/user-delete', {
      title: 'Delete user',
      target,
      isSelf: target.id === req.user.id,
      managedByEnv: usersService.isEnvAdmin(target),
      ownAccountMessage: OWN_ACCOUNT.remove,
      envAdminMessage: ENV_ADMIN_DELETE_MESSAGE,
      error,
    });
  }

  function withTargetUser(
    handler,
    rerender = (req, res, target, message) => renderUser(req, res, target, { status: 400, error: message }),
  ) {
    return async (req, res) => {
      const target = loadTarget(req);
      if (!target) return notFound(res);
      return withFormErrors(
        res,
        () => handler(req, res, target),
        (message) => rerender(req, res, target, message),
      );
    };
  }

  router.get(ADMIN_ROUTES.users, (req, res) => {
    const balances = creditsService.balances();
    const rows = usersService.all().map((user) => ({
      id: user.id,
      name: user.display_name,
      email: user.email,
      role: user.role,
      admin: isAdmin(user),
      accountStatus: accountStatus(user.disabled),
      balance: balances.get(user.id) ?? 0,
      joined: formatUtc(user.created_at),
    }));
    renderInShell(res, 'pages/admin/users', { title: 'Users', rows, notice: noticeFor(NOTICES, req.query.notice) });
  });

  router.get(`${ADMIN_ROUTES.users}/:id`, (req, res) => {
    const target = loadTarget(req);
    if (!target) return notFound(res);
    const issued = shownOnce.take(req, `reset:${target.id}`);
    if (!issued) return renderUser(req, res, target);
    noStore(res);
    return renderUser(req, res, target, {
      link: { url: resetUrl(publicUrl, req, issued.token), kind: 'reset', expires: formatUtc(issued.expiresAt) },
    });
  });

  router.post(
    `${ADMIN_ROUTES.users}/:id/credits`,
    withTargetUser(
      (req, res, target) => {
        const body = req.body ?? {};
        const { kind, emptied } = creditsService.adjust({
          userId: target.id,
          action: body.action,
          amount: body.amount,
          note: body.note,
          actorId: req.user.id,
        });
        const notice = kind === 'grant' ? 'credits_granted' : emptied ? 'credits_emptied' : 'credits_removed';
        return seeOther(res, `${PATH_TO.adminUser(target.id)}?notice=${notice}`);
      },
      (req, res, target, message) =>
        renderUser(req, res, target, { status: 400, error: message, form: req.body ?? {} }),
    ),
  );

  router.post(
    `${ADMIN_ROUTES.users}/:id/reset-link`,
    withTargetUser((req, res, target) => {
      const { token, expiresAt } = resetService.issue(target.id, req.user.id);
      shownOnce.put(req, `reset:${target.id}`, { token, expiresAt });
      return seeOther(res, PATH_TO.adminUser(target.id));
    }),
  );

  router.post(
    `${ADMIN_ROUTES.users}/:id/disable`,
    withTargetUser((req, res, target) => {
      usersService.disable(target.id, req.user.id);
      return seeOther(res, `${PATH_TO.adminUser(target.id)}?notice=disabled`);
    }),
  );

  router.post(
    `${ADMIN_ROUTES.users}/:id/enable`,
    withTargetUser((req, res, target) => {
      usersService.enable(target.id);
      return seeOther(res, `${PATH_TO.adminUser(target.id)}?notice=enabled`);
    }),
  );

  router.post(
    `${ADMIN_ROUTES.users}/:id/role`,
    withTargetUser((req, res, target) => {
      usersService.setRole(target.id, String(req.body?.role ?? ''), req.user.id);
      return seeOther(res, `${PATH_TO.adminUser(target.id)}?notice=role`);
    }),
  );

  router.get(`${ADMIN_ROUTES.users}/:id/delete`, (req, res) => {
    const target = loadTarget(req);
    if (!target) return notFound(res);
    return renderDeletePage(req, res, target);
  });

  router.post(
    `${ADMIN_ROUTES.users}/:id/delete`,
    withTargetUser(
      (req, res, target) => {
        usersService.remove(target.id, req.user.id);
        return seeOther(res, `${PATHS.admin.users}?notice=deleted`);
      },
      (req, res, target, message) => renderDeletePage(req, res, target, { status: 400, error: message }),
    ),
  );

  return router;
}
