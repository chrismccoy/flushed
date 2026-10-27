import { ADMIN, isAdmin } from '../domain/roles.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { applyPasswordHash } from '../services/auth.service.js';

export async function syncEnvAdmin({ config, db, users, sessions, resetTokens, logger }) {
  const { email, password, name } = config.admin ?? {};
  if (!email || !password) return null;

  const row = users.byEmail(email);
  if (!row) {
    users.insert({ email, displayName: name, passwordHash: await hashPassword(password), role: ADMIN });
    logger?.info?.('env admin created', { email });
    return 'created';
  }

  const promote = !isAdmin(row);
  const enable = Boolean(row.disabled);
  const passwordHash = (await verifyPassword(password, users.passwordHashById(row.id)))
    ? null
    : await hashPassword(password);
  db.transaction(() => {
    if (promote) users.setRole(row.id, ADMIN);
    if (enable) users.setDisabled(row.id, false);
    if (passwordHash) {
      resetTokens.removeUnusedForUser(row.id);
      applyPasswordHash({ users, sessions }, row.id, passwordHash);
    }
  })();

  if (promote) logger?.warn?.('env admin promoted an existing account to admin', { email, previousRole: row.role });
  if (enable) logger?.warn?.('env admin re-enabled a disabled account', { email });
  if (!passwordHash) {
    logger?.info?.('env admin unchanged', { email });
    return 'unchanged';
  }
  logger?.info?.('env admin password updated', { email });
  return 'password updated';
}
