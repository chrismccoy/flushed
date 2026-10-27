import { nowIso, systemNow } from '../lib/time.js';


export function createVersionsRepository(db, { now = systemNow } = {}) {
  const maxStmt = db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM content_versions WHERE block = ?');
  const insertStmt = db.prepare(
    `INSERT INTO content_versions (block, version, body, message, author_id, restored_from, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertTx = db.transaction((block, body, message, authorId, restoredFrom, createdAt) => {
    const version = maxStmt.get(block).v + 1;
    insertStmt.run(block, version, body, message, authorId ?? null, restoredFrom ?? null, createdAt);
    return version;
  });
  const select = `SELECT cv.*, u.display_name AS author_name
                  FROM content_versions cv LEFT JOIN users u ON u.id = cv.author_id`;
  const getStmt = db.prepare(`${select} WHERE cv.block = ? AND cv.version = ?`);
  const latestStmt = db.prepare(`${select} WHERE cv.block = ? ORDER BY cv.version DESC LIMIT 1`);
  const listStmt = db.prepare(`${select} WHERE cv.block = ? ORDER BY cv.version DESC`);

  return {
    insert: ({ block, body, message, authorId, restoredFrom }) =>
      insertTx.immediate(block, body, message, authorId, restoredFrom, nowIso(now)),
    byVersion: (block, version) => getStmt.get(block, version) ?? null,
    latest: (block) => latestStmt.get(block) ?? null,
    forBlock: (block) => listStmt.all(block),
  };
}

