import { ValidationError } from '../lib/errors.js';
import { newToken } from '../lib/tokens.js';
import { hashPassword } from '../lib/password.js';
import { ENV_ADMIN_MESSAGE, assertNotEnvAdmin, isEnvAdmin } from '../domain/env-admin.js';
import { MS_PER_HOUR, isoAfter, nowIso, systemNow } from '../lib/time.js';
import { createLinkLookup } from '../domain/links.js';
import { RESET_HOURS } from '../domain/limits.js';


export function createResetService({ db, resetTokens, authService, users, envAdminEmail = null, now = systemNow }) {
  const isEnvAdminId = (userId) => Boolean(envAdminEmail) && isEnvAdmin(envAdminEmail, users.byId(userId));

  const links = createLinkLookup({
    byToken: (token) => resetTokens.byToken(token),
    kind: 'reset',
    nowIso: () => nowIso(now),
    refuse: (row) => (isEnvAdminId(row.user_id) ? ENV_ADMIN_MESSAGE : null),
  });
  const { problemForToken, requireUsable } = links;

  function issue(userId, createdBy) {
    assertNotEnvAdmin(envAdminEmail, users.byId(userId));
    const token = newToken();
    const expiresAt = isoAfter(now(), RESET_HOURS * MS_PER_HOUR);
    db.transaction(() => {
      resetTokens.removeUnusedForUser(userId);
      resetTokens.insert({ userId, token, createdBy, expiresAt });
    })();
    return { token, expiresAt };
  }

  async function redeem(token, password) {
    const row = requireUsable(token);
    authService.validatePassword(password);
    const passwordHash = await hashPassword(password);
    db.transaction(() => {
      if (!resetTokens.markUsed(row.id)) throw new ValidationError(links.concurrentUseMessage());
      authService.applyPasswordHash(row.user_id, passwordHash);
    })();
  }

  return { issue, problemForToken, redeem };
}
