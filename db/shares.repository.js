import { isIP } from 'node:net';
import { nowIso, systemNow } from '../lib/time.js';
import { hashToken } from '../lib/tokens.js';
import { clampLimit, cursorId } from '../lib/paging.js';

const USER_AGENT_MAX = 200;
export const SHARE_VIEWS_SHOWN = 100;

function ipv6Groups(ip) {
  const toGroups = (part) =>
    part
      .split(':')
      .filter(Boolean)
      .flatMap((group) => {
        if (!group.includes('.')) return [parseInt(group, 16)];
        const [a, b, c, d] = group.split('.').map(Number);
        return [(a << 8) | b, (c << 8) | d];
      });
  const [head, tail] = ip.includes('::') ? ip.split('::') : [ip, null];
  const front = toGroups(head);
  const back = tail === null ? [] : toGroups(tail);
  return [...front, ...new Array(8 - front.length - back.length).fill(0), ...back];
}

export function truncateIp(ip) {
  if (typeof ip !== 'string') return null;
  const address = ip.trim().replace(/%.*$/, '');
  const version = isIP(address);
  if (version === 4) return address.replace(/\.\d+$/, '.0');
  if (version !== 6) return null;
  const groups = ipv6Groups(address.toLowerCase());
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.0`;
  }
  const kept = groups.slice(0, 3);
  while (kept.length > 0 && kept.at(-1) === 0) kept.pop();
  return `${kept.map((group) => group.toString(16)).join(':')}::`;
}





export function createSharesRepository(db, { now = systemNow } = {}) {
  const insertStmt = db.prepare(
    'INSERT INTO result_shares (analysis_id, token_hash, nonce, created_at) VALUES (?, ?, ?, ?)',
  );
  const liveStmt = db.prepare('SELECT * FROM result_shares WHERE analysis_id = ? AND revoked_at IS NULL');
  const byHashStmt = db.prepare(
    `SELECT s.*, a.deleted_at, a.user_id, u.disabled AS owner_disabled
       FROM result_shares s
       JOIN analyses a ON a.id = s.analysis_id
       JOIN users u ON u.id = a.user_id
      WHERE s.token_hash = ?`,
  );
  const byIdStmt = db.prepare('SELECT * FROM result_shares WHERE id = ?');
  const revokeStmt = db.prepare(
    'UPDATE result_shares SET revoked_at = ?, revoked_by = ?, nonce = NULL WHERE id = ? AND revoked_at IS NULL',
  );
  const insertViewStmt = db.prepare(
    'INSERT INTO result_share_views (share_id, viewed_at, ip, user_agent) VALUES (?, ?, ?, ?)',
  );
  const bumpStmt = db.prepare('UPDATE result_shares SET view_count = view_count + 1, last_viewed_at = ? WHERE id = ?');
  const liveSelect = `SELECT s.id, s.analysis_id, s.token_hash, s.nonce, s.created_at, s.view_count, s.last_viewed_at,
            a.sample_type, a.classification, a.deleted_at,
            u.display_name AS owner_name, u.email AS owner_email, u.disabled AS owner_disabled
       FROM result_shares s
       JOIN analyses a ON a.id = s.analysis_id
       JOIN users u ON u.id = a.user_id`;
  const listLiveStmt = db.prepare(
    `${liveSelect}
      WHERE s.revoked_at IS NULL AND (? IS NULL OR s.id < ?)
      ORDER BY s.id DESC
      LIMIT ?`,
  );
  const liveByIdStmt = db.prepare(`${liveSelect} WHERE s.id = ? AND s.revoked_at IS NULL`);
  const countLiveStmt = db.prepare('SELECT COUNT(*) AS n FROM result_shares WHERE revoked_at IS NULL');
  const viewsStmt = db.prepare(
    'SELECT * FROM result_share_views WHERE share_id = ? ORDER BY viewed_at DESC, id DESC LIMIT ?',
  );
  const liveIdsStmt = db.prepare(
    `SELECT s.analysis_id FROM result_shares s
       JOIN analyses a ON a.id = s.analysis_id
      WHERE a.user_id = ? AND s.revoked_at IS NULL`,
  );
  const purgeStmt = db.prepare('DELETE FROM result_share_views WHERE viewed_at < ?');
  const recordViewTx = db.transaction((shareId, ip, userAgent) => {
    const at = nowIso(now);
    insertViewStmt.run(shareId, at, ip, userAgent);
    bumpStmt.run(at, shareId);
  });
  return {
    insert({ analysisId, token, nonce }) {
      return Number(insertStmt.run(analysisId, hashToken(token), nonce, nowIso(now)).lastInsertRowid);
    },

    liveForAnalysis(analysisId) {
      return liveStmt.get(analysisId) ?? null;
    },

    byToken(token) {
      return byHashStmt.get(hashToken(token)) ?? null;
    },

    byId(id) {
      return byIdStmt.get(id) ?? null;
    },

    revoke(id, revokedBy) {
      return revokeStmt.run(nowIso(now), revokedBy ?? null, id).changes === 1;
    },

    recordView(shareId, { ip, userAgent } = {}) {
      recordViewTx(shareId, truncateIp(ip), userAgent == null ? null : String(userAgent).slice(0, USER_AGENT_MAX));
    },

    listLive({ beforeId, limit } = {}) {
      const before = cursorId(beforeId);
      return listLiveStmt.all(before, before, clampLimit(limit));
    },

    liveById(id) {
      return liveByIdStmt.get(id) ?? null;
    },

    countLive() {
      return countLiveStmt.get().n;
    },

    views(shareId, limit = SHARE_VIEWS_SHOWN) {
      return viewsStmt.all(shareId, limit);
    },

    liveAnalysisIds(userId) {
      return new Set(liveIdsStmt.all(userId).map((r) => r.analysis_id));
    },

    purgeViewsBefore(iso) {
      return purgeStmt.run(iso).changes;
    },
  };
}

