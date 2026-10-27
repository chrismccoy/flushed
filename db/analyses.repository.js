import { PROMPT_PAIR_SEPARATOR } from '../domain/prompt-pairs.js';
import { nowIso, systemNow, toIso } from '../lib/time.js';
import { clampLimit, cursorId } from '../lib/paging.js';

const toSqlBool = (value) => (value === null ? null : value ? 1 : 0);

const TRASHED = 'deleted_at IS NOT NULL';
const LIVE = 'deleted_at IS NULL';

const COLUMNS = [
  'user_id',
  'source',
  'sample_type',
  'classification',
  'confidence',
  'image_quality',
  'sample_detected',
  'color_description',
  'color_intensity',
  'clarity',
  'possible_explanations',
  'limiting_factors',
  'model_name',
  'prompt_version',
  'classification_version',
  'shared_ref',
  'sample_ref',
  'explanations_ref',
  'instructions_sha256',
  'health_tips',
];

function parseJsonColumn(text, fallback) {
  if (text == null || text === '') return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function hydrate(row) {
  if (!row) return null;
  return {
    ...row,
    sample_detected: Boolean(row.sample_detected),
    reviewer_correct: row.reviewer_correct === null ? null : Boolean(row.reviewer_correct),
    limiting_factors: parseJsonColumn(row.limiting_factors, []),
    possible_explanations: parseJsonColumn(row.possible_explanations, {}),
    health_tips: parseJsonColumn(row.health_tips, null),
  };
}


export function createAnalysesRepository(db, { now = systemNow } = {}) {
  const shapes = new Map();
  const prepared = (sql) => {
    if (!shapes.has(sql)) shapes.set(sql, db.prepare(sql));
    return shapes.get(sql);
  };
  const countBySampleTypeStmt = db.prepare(
    `SELECT sample_type, COUNT(*) AS n FROM analyses WHERE ${LIVE} GROUP BY sample_type ORDER BY sample_type`,
  );
  const promptPairsStmt = db.prepare(
    `SELECT shared_ref || '${PROMPT_PAIR_SEPARATOR}' || sample_ref AS pair FROM analyses WHERE sample_type = ? AND ${LIVE}
     GROUP BY pair ORDER BY MAX(id) DESC`,
  );
  const insertStmt = db.prepare(
    `INSERT INTO analyses (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map((c) => `@${c}`).join(', ')})`,
  );
  const byIdStmt = db.prepare(`SELECT * FROM analyses WHERE id = ? AND ${LIVE}`);
  const byIdAnyStmt = db.prepare('SELECT * FROM analyses WHERE id = ?');
  const trashStmt = db.prepare(`UPDATE analyses SET deleted_at = ? WHERE id = ? AND user_id = ? AND ${LIVE}`);
  const trashByIdStmt = db.prepare(`UPDATE analyses SET deleted_at = ? WHERE id = ? AND ${LIVE}`);
  const restoreStmt = db.prepare(`UPDATE analyses SET deleted_at = NULL WHERE id = ? AND user_id = ? AND ${TRASHED}`);
  const purgeStmt = db.prepare(`DELETE FROM analyses WHERE id = ? AND user_id = ? AND ${TRASHED}`);
  const emptyStmt = db.prepare(`DELETE FROM analyses WHERE user_id = ? AND ${TRASHED}`);
  const countTrashedStmt = db.prepare(`SELECT COUNT(*) AS n FROM analyses WHERE user_id = ? AND ${TRASHED}`);
  const purgeBeforeStmt = db.prepare(`DELETE FROM analyses WHERE ${TRASHED} AND deleted_at < ?`);
  const reviewStmt = db.prepare(
    `UPDATE analyses SET reference_label = ?, reviewer_correct = ?, reviewer_note = ?, reviewed_at = ?
     WHERE id = ? AND ${LIVE}`,
  );
  const trashCursorStmt = db.prepare(`SELECT id, deleted_at FROM analyses WHERE id = ? AND user_id = ? AND ${TRASHED}`);

  function page({ sampleType, userId, beforeId, limit }) {
    const where = [LIVE];
    const params = [];
    if (userId !== undefined && userId !== null) {
      where.push('user_id = ?');
      params.push(userId);
    }
    if (sampleType) {
      where.push('sample_type = ?');
      params.push(sampleType);
    }
    const before = cursorId(beforeId);
    if (before) {
      where.push('id < ?');
      params.push(before);
    }
    params.push(clampLimit(limit));
    const sql = `SELECT * FROM analyses WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`;
    return prepared(sql)
      .all(...params)
      .map(hydrate);
  }

  const byId = (id) => hydrate(byIdStmt.get(id));

  const requireUserId = (userId, method) => {
    if (userId === undefined || userId === null) throw new Error(`${method} requires a userId`);
  };

  return {
    insert(row) {
      const params = {};
      for (const c of COLUMNS) params[c] = row[c];
      params.sample_detected = row.sample_detected ? 1 : 0;
      params.possible_explanations = JSON.stringify(row.possible_explanations ?? {});
      params.limiting_factors = JSON.stringify(row.limiting_factors ?? []);
      params.health_tips = row.health_tips == null ? null : JSON.stringify(row.health_tips);
      return Number(insertStmt.run(params).lastInsertRowid);
    },
    byId,
    byIdIncludingTrashed: (id) => hydrate(byIdAnyStmt.get(id)),
    forUser(userId, opts = {}) {
      requireUserId(userId, 'forUser');
      return page({ ...opts, userId });
    },
    all: (opts = {}) => page(opts),
    countBySampleType: () => countBySampleTypeStmt.all(),
    trashOwned(id, userId, at = now()) {
      requireUserId(userId, 'trashOwned');
      return trashStmt.run(toIso(at), id, userId).changes === 1;
    },
    trashById(id, at = now()) {
      return trashByIdStmt.run(toIso(at), id).changes === 1;
    },
    restoreOwned(id, userId) {
      requireUserId(userId, 'restoreOwned');
      return restoreStmt.run(id, userId).changes === 1;
    },
    purgeOwned(id, userId) {
      requireUserId(userId, 'purgeOwned');
      return purgeStmt.run(id, userId).changes === 1;
    },
    emptyTrash(userId) {
      requireUserId(userId, 'emptyTrash');
      return emptyStmt.run(userId).changes;
    },
    trashedForUser(userId, { beforeId, limit } = {}) {
      requireUserId(userId, 'trashedForUser');
      const where = ['user_id = ?', TRASHED];
      const params = [userId];
      const before = cursorId(beforeId);
      const cursor = before ? trashCursorStmt.get(before, userId) : undefined;
      if (before && !cursor) return [];
      if (cursor) {
        where.push('(deleted_at < ? OR (deleted_at = ? AND id < ?))');
        params.push(cursor.deleted_at, cursor.deleted_at, cursor.id);
      }
      params.push(clampLimit(limit));
      return prepared(`SELECT * FROM analyses WHERE ${where.join(' AND ')} ORDER BY deleted_at DESC, id DESC LIMIT ?`)
        .all(...params)
        .map(hydrate);
    },
    countTrashed: (userId) => countTrashedStmt.get(userId).n,
    purgeTrashedBefore: (isoCutoff) => purgeBeforeStmt.run(isoCutoff).changes,
    review(id, { reference_label = null, reviewer_correct = null, reviewer_note = null } = {}) {
      const changed = reviewStmt.run(
        reference_label,
        toSqlBool(reviewer_correct),
        reviewer_note,
        nowIso(now),
        id,
      ).changes;
      return changed ? byId(id) : null;
    },
    evaluationRows({ sampleType, promptPair } = {}) {
      const where = ['sample_type = ?', LIVE];
      const params = [sampleType];
      if (promptPair) {
        where.push(`(shared_ref || '${PROMPT_PAIR_SEPARATOR}' || sample_ref) = ?`);
        params.push(promptPair);
      }
      return prepared(
        `SELECT sample_type, classification, reference_label FROM analyses WHERE ${where.join(' AND ')} ORDER BY id`,
      ).all(...params);
    },
    promptPairs(sampleType) {
      return promptPairsStmt.all(sampleType).map((r) => r.pair);
    },
  };
}

