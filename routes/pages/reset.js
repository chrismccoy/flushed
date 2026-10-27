import { Router } from 'express';
import { renderPublic, seeOther, withFormErrors } from '../respond.js';
import { formLimit } from '../rate-limit.js';
import { PATHS } from '../../config/paths.js';

export function createResetRouter({ resetService, publicFormLimiter }) {
  const router = Router();

  function render(req, res, { status = 200, error = null } = {}) {
    return renderPublic(res.status(status), 'pages/reset', {
      title: 'Set a new password',
      problem: resetService.problemForToken(req.params.token),
      error,
      token: req.params.token,
    });
  }

  router.get(`${PATHS.reset}/:token`, (req, res) => render(req, res));

  const limit = formLimit({ limiter: publicFormLimiter, key: (req) => `reset|${req.ip}`, render });

  router.post(`${PATHS.reset}/:token`, limit, (req, res) =>
    withFormErrors(
      res,
      async () => {
        await resetService.redeem(req.params.token, String(req.body?.password ?? ''));
        return seeOther(res, `${PATHS.login}?reset=1`);
      },
      (message) => render(req, res, { status: 400, error: message }),
    ),
  );

  return router;
}
