import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';
import { openDatabase } from '../../db/database.js';
import { migrate, MIGRATIONS } from '../../db/migrations.js';
import { createSharesRepository } from '../../db/shares.repository.js';
import { createSettingsRepository } from '../../db/settings.repository.js';
import { deepFreeze } from '../../lib/deep-freeze.js';
import { AppError, NotFoundError, ProviderError, ValidationError } from '../../lib/errors.js';
import { createAppContext } from '../../app/context.js';
import { loadConfig } from '../../config/index.js';
import { PATH_TO, PATHS } from '../../config/paths.js';
import { toKpiTiles } from '../../routes/pages/admin/overview.js';
import { UPLOAD_PATHS } from '../../routes/upload-paths.js';
import { dbAtVersion, freshDb } from '../helpers/db.js';
import { insertAnalysis, insertBareUser } from '../helpers/fixtures.js';
import { withApp } from '../helpers/http.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

test('#1 services/analysis.service.js passes Prettier (the ignored logger error is a commented catch)', async () => {
  const file = path.join(ROOT, 'services/analysis.service.js');
  const options = { ...(await prettier.resolveConfig(file)), filepath: file };
  assert.ok(await prettier.check(fs.readFileSync(file, 'utf8'), options), 'prettier --check fails');
});

test('#3 migrating drops result_share_views.country and share views still record and read', () => {
  const old = dbAtVersion(8);
  assert.ok(old.pragma('table_info(result_share_views)').some((c) => c.name === 'country'));
  assert.deepEqual(migrate(old), { from: 8, to: MIGRATIONS.at(-1).version });
  assert.equal(
    old.pragma('table_info(result_share_views)').some((c) => c.name === 'country'),
    false,
    'country column is gone after migrate',
  );
  old.close();

  const db = freshDb();
  const columns = db.pragma('table_info(result_share_views)').map((c) => c.name);
  assert.deepEqual(columns, ['id', 'share_id', 'viewed_at', 'ip', 'user_agent']);
  const shares = createSharesRepository(db);
  const userId = insertBareUser(db);
  const analysisId = insertAnalysis(db, userId);
  const shareId = shares.insert({ analysisId, token: 't'.repeat(43), nonce: 'n' });
  shares.recordView(shareId, { ip: '198.51.100.9', userAgent: 'Agent' });
  const [view] = shares.views(shareId);
  assert.equal(view.ip, '198.51.100.0');
  assert.equal(view.user_agent, 'Agent');
  assert.equal('country' in view, false);
  db.close();
});

test('#4 settings get returns undefined for a missing or unparsable key and null only for a stored JSON null', () => {
  const db = freshDb();
  const settings = createSettingsRepository(db);
  assert.equal(settings.get('missing'), undefined);
  settings.set('stored_null', null);
  assert.equal(settings.get('stored_null'), null);
  db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('broken', '{not json', '2026-01-01')").run();
  assert.equal(settings.get('broken'), undefined);
  assert.equal(settings.get('missing') === settings.get('stored_null'), false, 'the two cases are distinguishable');
  db.close();
});

test('#5 a file: DATABASE_PATH is resolved from the project folder like any other relative path', () => {
  assert.equal(loadConfig({ DATABASE_PATH: 'file:x.db' }).databasePath, path.join(ROOT, 'file:x.db'));
});

test('#5 a file: DATABASE_PATH is an ordinary path whose parent directory is created', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-db-'));
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    const db = openDatabase('file:nested/app.db');
    migrate(db);
    db.close();
    assert.ok(fs.existsSync(path.join(dir, 'file:nested', 'app.db')));
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#6 deepFreeze handles a cyclic object and freezes every node', () => {
  const a = { name: 'a', list: [] };
  const b = { name: 'b', back: a };
  a.child = b;
  a.list.push(a, b);
  const frozen = deepFreeze(a);
  assert.equal(frozen, a);
  assert.ok(Object.isFrozen(a));
  assert.ok(Object.isFrozen(b));
  assert.ok(Object.isFrozen(a.list));
});

test('#7 DEFAULT_EXPLANATIONS is deep-frozen at its source, before domain/blocks.js loads', () => {
  const script = `
    const { DEFAULT_EXPLANATIONS: d } = await import('./domain/explanation-defaults.js');
    const allFrozen = (v) => !v || typeof v !== 'object' || (Object.isFrozen(v) && Object.values(v).every(allFrozen));
    const before = allFrozen(d);
    await import('./domain/blocks.js');
    process.stdout.write(JSON.stringify({ before, after: allFrozen(d) }));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { before: true, after: true });
});

test('#8 AppError has no own cause property unless a cause is given', () => {
  assert.equal('cause' in new AppError('x'), false);
  assert.equal('cause' in new NotFoundError(), false);
  assert.equal('cause' in new ValidationError('bad'), false);
  assert.equal('cause' in new ProviderError('down', { status: 500 }), false);
  const root = new Error('root');
  assert.equal(new ValidationError('bad', { cause: root }).cause, root);
  assert.equal(new ProviderError('down', { cause: root }).cause, root);
  assert.equal(Object.hasOwn(new AppError('x', { cause: null }), 'cause'), true, 'an explicit null cause is kept');
});

test('#9 createAppContext without a config throws a clear TypeError', () => {
  assert.throws(() => createAppContext(), { name: 'TypeError', message: 'createAppContext needs a config' });
  assert.throws(() => createAppContext({ db: freshDb() }), {
    name: 'TypeError',
    message: 'createAppContext needs a config',
  });
});

test('#10 item, restore and diff builders URL-encode their arguments but keep route placeholders', () => {
  assert.equal(PATH_TO.historyItem('a/b?c'), `${PATHS.history}/a%2Fb%3Fc`);
  assert.equal(PATH_TO.adminUser('x y', 'do it'), `${PATHS.admin.users}/x%20y/do%20it`);
  assert.equal(PATH_TO.blockRestore('a/b', '1#2'), `${PATHS.admin.blocks}/a%2Fb/restore/1%232`);
  assert.equal(PATH_TO.blockDiff('a b', '1&x=2', '3'), `${PATHS.admin.blocks}/a%20b/diff?a=1%26x%3D2&b=3`);
  assert.equal(PATH_TO.job(':id'), `${PATHS.jobs}/:id`);
  assert.equal(PATH_TO.historyItem(':id', 'share'), `${PATHS.history}/:id/share`);
  assert.equal(PATH_TO.historyItem(7, 'share'), `${PATHS.history}/7/share`);
});

test('#11 a multipart upload POST with a body token is CSRF-checked the same whatever the path case', async () => {
  await withApp({}, async (app) => {
    const session = await app.signedIn({ credits: 1 });
    for (const lower of [UPLOAD_PATHS.front, UPLOAD_PATHS.queue]) {
      const upper = lower.toUpperCase();
      const body = (p) => {
        const form = new FormData();
        form.set('_csrf', session.csrf);
        form.set('sample_type', 'urine');
        return app.request(p, {
          cookie: session.cookie,
          headers: { accept: 'application/json' },
          body: form,
        });
      };
      const okLower = await body(lower);
      const okUpper = await body(upper);
      assert.notEqual(okLower.status, 403, `${lower} accepts a body token`);
      assert.equal(okUpper.status, okLower.status, `${upper} accepts a body token like ${lower}`);
    }
  });
});

test('#13 the Users tile help line pluralizes role counts', () => {
  const tile = (byRole) =>
    toKpiTiles({ userStats: { total: 0, byRole, disabled: 1 }, queueDepth: 0, failedJobs: 0 })[0];
  assert.equal(tile({ admin: 1, user: 4 }).help, '1 admin, 4 users, 1 disabled');
  assert.equal(tile({ admin: 2, user: 1 }).help, '2 admins, 1 user, 1 disabled');
  assert.equal(tile({}).help, '0 admins, 0 users, 1 disabled');
});
