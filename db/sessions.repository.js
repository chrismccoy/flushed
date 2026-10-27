import { hashToken, newToken } from '../lib/tokens.js';
import { nowIso, systemNow, toIso } from '../lib/time.js';


export function createSessionsRepository(db, { now = systemNow } = {}) {
  const insertStmt = db.prepare('INSERT INTO sessions (token, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)');
  const findStmt = db.prepare('SELECT * FROM sessions WHERE token = ? AND expires_at > ?');
  const removeStmt = db.prepare('DELETE FROM sessions WHERE token = ?');
  const removeForUserStmt = db.prepare('DELETE FROM sessions WHERE user_id = ?');
  const sweepStmt = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  return {
    create(userId, expiresAt) {
      const token = newToken();
      const csrfToken = newToken();
      insertStmt.run(hashToken(token), userId, csrfToken, toIso(expiresAt));
      return { token, csrfToken };
    },
    byToken: (token) => findStmt.get(hashToken(token), nowIso(now)) ?? null,
    remove: (token) => removeStmt.run(hashToken(token)).changes === 1,
    removeForUser: (userId) => removeForUserStmt.run(userId).changes,
    sweep: () => sweepStmt.run(nowIso(now)).changes,
  };
}

