const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

const SCHEMA_V1 = `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT NOT NULL UNIQUE,
    display_name  TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('user','admin')),
    disabled      INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL DEFAULT (${NOW}),
    updated_at    TEXT NOT NULL DEFAULT (${NOW})
  );

  CREATE TABLE sessions (
    token      TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    expires_at TEXT NOT NULL
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);

  CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT (${NOW})
  );

  CREATE TABLE content_versions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    block         TEXT NOT NULL CHECK (block IN ('prompt_shared','prompt_urine','prompt_stool','explanations')),
    version       INTEGER NOT NULL,
    body          TEXT NOT NULL,
    message       TEXT,
    author_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    restored_from INTEGER,
    created_at    TEXT NOT NULL DEFAULT (${NOW}),
    UNIQUE (block, version)
  );
  CREATE INDEX idx_content_versions_block ON content_versions(block, version DESC);

  CREATE TABLE analyses (
    id                     INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id                INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source                 TEXT NOT NULL CHECK (source IN ('front','queue')),
    created_at             TEXT NOT NULL DEFAULT (${NOW}),
    sample_type            TEXT NOT NULL DEFAULT 'urine' CHECK (sample_type IN ('urine','stool')),
    classification         TEXT NOT NULL,
    confidence             TEXT NOT NULL CHECK (confidence IN ('high','moderate','low')),
    image_quality          TEXT NOT NULL CHECK (image_quality IN ('good','limited','inconclusive')),
    sample_detected        INTEGER NOT NULL CHECK (sample_detected IN (0,1)),
    color_description      TEXT NOT NULL,
    color_intensity        TEXT NOT NULL DEFAULT 'unable_to_assess',
    clarity                TEXT NOT NULL DEFAULT 'unable_to_assess',
    possible_explanations  TEXT NOT NULL DEFAULT '{}',
    limiting_factors       TEXT NOT NULL DEFAULT '[]',
    model_name             TEXT NOT NULL,
    prompt_version         TEXT NOT NULL,
    classification_version TEXT NOT NULL DEFAULT '2.0',
    shared_ref             TEXT NOT NULL CHECK (shared_ref GLOB 'code:*' OR shared_ref GLOB 'admin:v[0-9]*'),
    sample_ref             TEXT NOT NULL CHECK (sample_ref GLOB 'code:*' OR sample_ref GLOB 'admin:v[0-9]*'),
    explanations_ref       TEXT NOT NULL CHECK (explanations_ref GLOB 'code:*' OR explanations_ref GLOB 'admin:v[0-9]*'),
    instructions_sha256    TEXT NOT NULL,
    reference_label        TEXT,
    reviewer_correct       INTEGER CHECK (reviewer_correct IN (0,1) OR reviewer_correct IS NULL),
    reviewer_note          TEXT,
    reviewed_at            TEXT
  );
  CREATE INDEX idx_analyses_user ON analyses(user_id, id DESC);
  CREATE INDEX idx_analyses_type_created ON analyses(sample_type, created_at DESC);

  CREATE TABLE jobs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sample_type TEXT NOT NULL CHECK (sample_type IN ('urine','stool')),
    status      TEXT NOT NULL CHECK (status IN ('pending','running','done','failed')),
    analysis_id INTEGER REFERENCES analyses(id) ON DELETE SET NULL,
    error       TEXT,
    created_at  TEXT NOT NULL DEFAULT (${NOW}),
    started_at  TEXT,
    finished_at TEXT
  );
  CREATE INDEX idx_jobs_status ON jobs(status);
  CREATE INDEX idx_jobs_user_status ON jobs(user_id, status);

  CREATE TABLE credit_ledger (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    delta       INTEGER NOT NULL,
    reason      TEXT NOT NULL CHECK (reason IN ('admin_grant','admin_remove','reserve','refund')),
    actor_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    analysis_id INTEGER REFERENCES analyses(id) ON DELETE SET NULL,
    job_id      INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    note        TEXT,
    created_at  TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX idx_credit_ledger_user ON credit_ledger(user_id);

  CREATE TABLE invites (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    role       TEXT NOT NULL CHECK (role IN ('user','admin')),
    label      TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    expires_at TEXT NOT NULL,
    used_at    TEXT,
    used_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    revoked_at TEXT
  );

  CREATE TABLE reset_tokens (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    expires_at TEXT NOT NULL,
    used_at    TEXT
  );
  CREATE INDEX idx_reset_tokens_user ON reset_tokens(user_id);

  CREATE TABLE rate_limit_windows (
    key        TEXT PRIMARY KEY,
    count      INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX idx_rate_limit_expires ON rate_limit_windows(expires_at);
`;

const SCHEMA_V2 = `
  ALTER TABLE credit_ledger ADD COLUMN settled_at TEXT;
  UPDATE credit_ledger SET settled_at = created_at WHERE reason = 'reserve' AND analysis_id IS NOT NULL;
`;

const SCHEMA_V3 = `
  ALTER TABLE analyses ADD COLUMN deleted_at TEXT;
  CREATE INDEX idx_analyses_user_deleted ON analyses(user_id, deleted_at);
`;

const SCHEMA_V4 = `
  ALTER TABLE invites ADD COLUMN token_enc TEXT;
`;

const SCHEMA_V5 = `
  ALTER TABLE credit_ledger ADD COLUMN refund_of INTEGER REFERENCES credit_ledger(id);
  UPDATE credit_ledger
     SET refund_of = CAST(substr(note, 8) AS INTEGER)
   WHERE reason = 'refund' AND note LIKE 'refund:%'
     AND id IN (SELECT MIN(id) FROM credit_ledger WHERE reason = 'refund' AND note LIKE 'refund:%' GROUP BY note)
     AND CAST(substr(note, 8) AS INTEGER) IN (SELECT id FROM credit_ledger WHERE reason = 'reserve');
  UPDATE credit_ledger SET note = NULL WHERE reason = 'refund' AND note LIKE 'refund:%';
  CREATE UNIQUE INDEX idx_credit_ledger_refund_of ON credit_ledger(refund_of) WHERE refund_of IS NOT NULL;
`;

const SCHEMA_V6 = `
  DELETE FROM sessions;
`;

const SCHEMA_V7 = `
  CREATE TABLE result_shares (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    analysis_id  INTEGER NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    nonce        TEXT,
    created_at   TEXT NOT NULL,
    revoked_at   TEXT,
    revoked_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    view_count   INTEGER NOT NULL DEFAULT 0,
    last_viewed_at TEXT
  );
  CREATE UNIQUE INDEX idx_result_shares_live ON result_shares(analysis_id) WHERE revoked_at IS NULL;

  CREATE TABLE result_share_views (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    share_id   INTEGER NOT NULL REFERENCES result_shares(id) ON DELETE CASCADE,
    viewed_at  TEXT NOT NULL,
    ip         TEXT,
    user_agent TEXT,
    country    TEXT
  );
  CREATE INDEX idx_result_share_views_share ON result_share_views(share_id, viewed_at DESC);
  CREATE INDEX idx_result_share_views_time ON result_share_views(viewed_at);
`;

const SCHEMA_V8 = 'ALTER TABLE analyses ADD COLUMN health_tips TEXT;';

const SCHEMA_V9 = 'ALTER TABLE result_share_views DROP COLUMN country;';

export const MIGRATIONS = [
  { version: 1, up: (db) => db.exec(SCHEMA_V1) },
  { version: 2, up: (db) => db.exec(SCHEMA_V2) },
  { version: 3, up: (db) => db.exec(SCHEMA_V3) },
  { version: 4, up: (db) => db.exec(SCHEMA_V4) },
  { version: 5, up: (db) => db.exec(SCHEMA_V5) },
  { version: 6, up: (db) => db.exec(SCHEMA_V6) },
  { version: 7, up: (db) => db.exec(SCHEMA_V7) },
  { version: 8, up: (db) => db.exec(SCHEMA_V8) },
  { version: 9, up: (db) => db.exec(SCHEMA_V9) },
];

export function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (${NOW})
  )`);
  const from = db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations').get().v;
  let to = from;
  for (const m of MIGRATIONS) {
    if (m.version <= from) continue;
    db.transaction(() => {
      m.up(db);
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(m.version);
    })();
    to = m.version;
  }
  return { from, to };
}
