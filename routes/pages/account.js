import { Router } from 'express';
import { InvalidCredentialsError, ValidationError } from '../../lib/errors.js';
import { clearSessionCookie, setSessionCookie } from '../session.js';
import { renderInShell, seeOther } from '../respond.js';
import { noticeFor } from '../../lib/params.js';
import { PATHS } from '../../config/paths.js';

const WRONG_CURRENT = 'Your current password is incorrect.';

const NOTICES = { changed: 'Password changed.' };

export function createAccountRouter({ authService, usersService, session }) {
  const router = Router();

  function render(req, res, { status = 200, error = null, notice = null } = {}) {
    return renderInShell(res.status(status), 'pages/account', {
      title: 'Account',
      managedByEnv: usersService.isEnvAdmin(req.user),
      error,
      notice,
    });
  }

  router.get(PATHS.account, (req, res) => render(req, res, { notice: noticeFor(NOTICES, req.query.notice) }));

  router.post(PATHS.accountPassword, async (req, res) => {
    const current = String(req.body?.current ?? '');
    const newPassword = String(req.body?.next ?? '');
    try {
      await authService.changePassword(req.user.id, current, newPassword);
    } catch (error) {
      if (error instanceof InvalidCredentialsError) return render(req, res, { status: 400, error: WRONG_CURRENT });
      if (error instanceof ValidationError) return render(req, res, { status: 400, error: error.publicMessage });
      throw error;
    }
    let token;
    try {
      ({ token } = await authService.signIn(req.user.email, newPassword));
    } catch {
      clearSessionCookie(res, session);
      return seeOther(res, `${PATHS.login}?reset=1`);
    }
    setSessionCookie(res, session, token);
    return seeOther(res, `${PATHS.account}?notice=changed`);
  });

  return router;
}
