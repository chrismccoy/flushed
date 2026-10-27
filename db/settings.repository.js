import { nowIso, systemNow } from '../lib/time.js';

const UNPARSABLE = Symbol('unparsable');

function parseValue(text) {
  try {
    return JSON.parse(text);
  } catch {
    return UNPARSABLE;
  }
}

export function createSettingsRepository(db, { now = systemNow } = {}) {
  const allStmt = db.prepare('SELECT key, value FROM settings');
  const getStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
  const setStmt = db.prepare(
    `INSERT INTO settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`,
  );
  return {
    all() {
      const out = {};
      for (const row of allStmt.all()) {
        const value = parseValue(row.value);
        if (value !== UNPARSABLE) out[row.key] = value;
      }
      return out;
    },
    get(key) {
      const row = getStmt.get(key);
      if (!row) return undefined;
      const value = parseValue(row.value);
      return value === UNPARSABLE ? undefined : value;
    },
    set(key, value, updatedBy = null) {
      setStmt.run(key, JSON.stringify(value), updatedBy, nowIso(now));
    },
  };
}

