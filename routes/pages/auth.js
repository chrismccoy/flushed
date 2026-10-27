import { Router } from 'express';
import { InvalidCredentialsError } from '../../lib/errors.js';
import { normalizeEmail } from '../../lib/email.js';
import { renderPublic, seeOther, withFormErrors } from '../respond.js';
import { clearSessionCookie, setSessionCookie } from '../session.js';
import { formLimit } from '../rate-limit.js';
import { PATHS } from '../../config/paths.js';

const RESET_NOTICE = 'Password updated. Sign in with your new password.';

function safeNext(nextPath) {
  if (
    typeof nextPath !== 'string' ||
    !nextPath.startsWith('/') ||
    nextPath.startsWith('//') ||
    nextPath.includes('\\')
  ) {
    return PATHS.front;
  }
  return nextPath;
}

export function createAuthRouter({ authService, session, publicFormLimiter, loginIpLimiter }) {
  const router = Router();

  function render(req, res, { status = 200, error = null } = {}) {
    const next = safeNext(req.query.next);
    return renderPublic(res.status(status), 'pages/login', {
      title: 'Sign in',
      error,
      notice: req.query.reset === '1' ? RESET_NOTICE : null,
      email: String(req.body?.email ?? ''),
      action: next === PATHS.front ? PATHS.login : `${PATHS.login}?next=${encodeURIComponent(next)}`,
    });
  }

  router.get(PATHS.login, (req, res) => {
    if (req.user) return seeOther(res, PATHS.front);
    return render(req, res);
  });

  const limit = formLimit({
    limiter: publicFormLimiter,
    key: (req) => `login|${req.ip}|${normalizeEmail(req.body?.email)}`,
    render,
  });

  const ipLimit = formLimit({
    limiter: loginIpLimiter,
    key: (req) => `login-ip|${req.ip}`,
    render,
  });

  router.post(PATHS.login, limit, ipLimit, (req, res) =>
    withFormErrors(
      res,
      async () => {
        const { token } = await authService.signIn(normalizeEmail(req.body?.email), String(req.body?.password ?? ''));
        setSessionCookie(res, session, token);
        return seeOther(res, safeNext(req.query.next));
      },
      (message) => render(req, res, { status: 400, error: message }),
      { also: [InvalidCredentialsError] },
    ),
  );

  router.post(PATHS.logout, (req, res) => {
    if (req.sessionToken) authService.signOut(req.sessionToken);
    clearSessionCookie(res, session);
    return seeOther(res, PATHS.login);
  });

  return router;
}
