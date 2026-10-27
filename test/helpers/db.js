import { openDatabase } from '../../db/database.js';
import { migrate, MIGRATIONS } from '../../db/migrations.js';
import { analysisRow } from './fixtures.js';

export function freshDb() {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}

function schemaMigrationsDdl() {
  const db = openDatabase(':memory:');
  try {
    migrate(db);
    return db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'").get().sql;
  } finally {
    db.close();
  }
}

export function dbAtVersion(version) {
  const db = openDatabase(':memory:');
  db.exec(schemaMigrationsDdl());
  for (const m of MIGRATIONS.filter((x) => x.version <= version)) {
    db.transaction(() => {
      m.up(db);
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(m.version);
    })();
  }
  return db;
}

export function insertAnalysisSql(db, userId, overrides) {
  const row = analysisRow(userId, overrides);
  const columns = Object.keys(row);
  const toSql = (value) =>
    typeof value === 'boolean'
      ? Number(value)
      : value !== null && typeof value === 'object'
        ? JSON.stringify(value)
        : value;
  const sql = `INSERT INTO analyses (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
  return Number(db.prepare(sql).run(...columns.map((column) => toSql(row[column]))).lastInsertRowid);
}
