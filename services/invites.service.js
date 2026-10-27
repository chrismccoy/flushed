import { ValidationError } from '../lib/errors.js';
import { hashPassword } from '../lib/password.js';
import { decrypt, encrypt } from '../lib/secret-box.js';
import { newToken } from '../lib/tokens.js';
import { boundedText } from '../lib/params.js';
import { MS_PER_DAY, isoAfter, nowIso, systemNow } from '../lib/time.js';
import { createLinkLookup } from '../domain/links.js';
import { isRole } from '../domain/roles.js';
import { INVITE_DAYS, MAX_INVITE_LABEL } from '../domain/limits.js';


export function createInvitesService({ db, invites, users, authService, encKey = null, now = systemNow }) {
  const links = createLinkLookup({
    byToken: (token) => invites.byToken(token),
    kind: 'invite',
    nowIso: () => nowIso(now),
  });
  const { statusOf, problemForToken, requireUsable } = links;

  function create({ role, label, createdBy, expiresInDays = INVITE_DAYS }) {
    if (!isRole(role)) throw new ValidationError('Choose a role.');
    const text = boundedText(label, MAX_INVITE_LABEL, `Keep the label to ${MAX_INVITE_LABEL} characters or fewer.`);
    const token = newToken();
    const expiresAt = isoAfter(now(), expiresInDays * MS_PER_DAY);
    const id = invites.insert({
      token,
      role,
      label: text || null,
      createdBy,
      expiresAt,
      tokenEnc: encKey ? encrypt(token, encKey) : null,
    });
    return { id, token, expiresAt };
  }

  function copyTokenFor(tokenEnc, status) {
    if (!encKey || !tokenEnc || status !== 'pending') return null;
    return decrypt(tokenEnc, encKey);
  }

  const list = () =>
    invites.all().map(({ token_enc: tokenEnc, ...row }) => {
      const status = statusOf(row);
      return { ...row, status, copyToken: copyTokenFor(tokenEnc, status) };
    });

  const revoke = (id) => invites.revoke(id);

  const exists = (id) => invites.all().some((row) => row.id === id);

  async function redeem(token, { email, displayName, password }) {
    requireUsable(token);
    const account = authService.checkNewAccount({ email, displayName, password });
    const passwordHash = await hashPassword(password);

    return db.transaction(() => {
      const row = requireUsable(token);
      let userId;
      try {
        userId = users.insert({ email: account.email, displayName: account.displayName, passwordHash, role: row.role });
      } catch (error) {
        if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          throw new ValidationError('An account with that email already exists.', { cause: error });
        }
        throw error;
      }
      if (!invites.markUsed(row.id, userId)) {
        throw new ValidationError(links.concurrentUseMessage());
      }
      return userId;
    })();
  }

  return { create, list, revoke, exists, problemForToken, redeem };
}
