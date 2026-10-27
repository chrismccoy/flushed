import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { verifyPassword } from '../../lib/password.js';
import { createAnalysesRepository } from '../../db/analyses.repository.js';
import { createSettingsRepository } from '../../db/settings.repository.js';
import { linkStatus } from '../../domain/links.js';
import { isPreviewBot } from '../../domain/share-links.js';
import { createLogger } from '../../lib/logger.js';
import { blockCodec } from '../../domain/block-codec.js';
import { getHealthTips } from '../../domain/health-tips.js';
import { toEditorModel } from '../../routes/pages/admin/versions-view.js';
import { validateReview } from '../../domain/review.js';
import { freshDb } from '../helpers/db.js';
import { insertAnalysis, insertBareUser } from '../helpers/fixtures.js';

test('#9 a stored hash whose N * r * p work exceeds the bound is refused', { timeout: 60_000 }, async () => {
  const N = 2 ** 16;
  const r = 16;
  const p = 2;
  const salt = randomBytes(16);
  const key = scryptSync('secret', salt, 64, { N, r, p, maxmem: 2 * 128 * N * r + 1024 * 1024 });
  const stored = `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${key.toString('hex')}`;
  assert.equal(await verifyPassword('secret', stored), false);
});

test('#9 a stored hash with the default parameters still verifies', async () => {
  const salt = randomBytes(16);
  const key = scryptSync('secret', salt, 64, { N: 16384, r: 8, p: 1 });
  assert.equal(await verifyPassword('secret', `scrypt$16384$8$1$${salt.toString('hex')}$${key.toString('hex')}`), true);
});

function trashSetup() {
  const db = freshDb();
  const alice = insertBareUser(db, { email: 'alice@example.com' });
  const repo = createAnalysesRepository(db);
  const ids = [1, 2, 3].map(() => insertAnalysis(db, alice));
  ids.forEach((id, i) => repo.trashOwned(id, alice, new Date(Date.UTC(2026, 0, 1 + i))));
  return { db, repo, alice, ids };
}

test('#19 trash paging returns an empty page when the cursor row was restored or purged', () => {
  const { repo, alice, ids } = trashSetup();
  const first = repo.trashedForUser(alice, { limit: 2 }).map((row) => row.id);
  assert.deepEqual(first, [ids[2], ids[1]]);
  assert.equal(repo.restoreOwned(ids[1], alice), true);
  assert.deepEqual(repo.trashedForUser(alice, { beforeId: ids[1], limit: 2 }), []);
  repo.trashOwned(ids[1], alice);
  repo.purgeOwned(ids[1], alice);
  assert.deepEqual(repo.trashedForUser(alice, { beforeId: ids[1], limit: 2 }), []);
});

test('#19 a malformed cursor still serves the first trash page', () => {
  const { repo, alice, ids } = trashSetup();
  assert.deepEqual(
    repo.trashedForUser(alice, { beforeId: 'abc' }).map((row) => row.id),
    [ids[2], ids[1], ids[0]],
  );
});

test('#23 a corrupt JSON column does not fail the whole analyses list', () => {
  const db = freshDb();
  const alice = insertBareUser(db, { email: 'alice@example.com' });
  const repo = createAnalysesRepository(db);
  const good = insertAnalysis(db, alice, { limiting_factors: ['glare'] });
  const bad = insertAnalysis(db, alice);
  db.prepare(
    "UPDATE analyses SET limiting_factors = '[oops', possible_explanations = '{bad', health_tips = 'nope' WHERE id = ?",
  ).run(bad);
  const rows = repo.forUser(alice);
  assert.deepEqual(
    rows.map((row) => row.id),
    [bad, good],
  );
  const corrupt = rows.find((row) => row.id === bad);
  assert.deepEqual(corrupt.limiting_factors, []);
  assert.deepEqual(corrupt.possible_explanations, {});
  assert.equal(corrupt.health_tips, null);
  assert.deepEqual(rows.find((row) => row.id === good).limiting_factors, ['glare']);
  assert.equal(repo.byId(bad).id, bad);
});

test('#23 a corrupt settings value is treated as unset', () => {
  const db = freshDb();
  const repo = createSettingsRepository(db);
  repo.set('model', 'gpt-test');
  db.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES ('effort', '{broken', '2026-01-01T00:00:00.000Z')",
  ).run();
  assert.deepEqual(repo.all(), { model: 'gpt-test' });
  assert.equal(repo.get('effort'), undefined);
  assert.equal(repo.get('model'), 'gpt-test');
});

test('#24 owner-scoped trash methods refuse a missing user ID', () => {
  const { repo, ids } = trashSetup();
  for (const userId of [undefined, null]) {
    assert.throws(() => repo.trashOwned(ids[0], userId), /trashOwned requires a userId/);
    assert.throws(() => repo.restoreOwned(ids[0], userId), /restoreOwned requires a userId/);
    assert.throws(() => repo.purgeOwned(ids[0], userId), /purgeOwned requires a userId/);
  }
});

test('#25 link expiry compares times, not strings', () => {
  const now = '2026-01-01T12:00:00.000Z';
  assert.equal(linkStatus({ expires_at: '2026-01-01 13:00:00' }, now), 'pending');
  assert.equal(linkStatus({ expires_at: '2026-01-01 11:00:00' }, now), 'expired');
  assert.equal(linkStatus({ expires_at: '2026-01-01T13:30:00+02:00' }, now), 'expired');
  assert.equal(linkStatus({ expires_at: '2026-01-01T12:00:00.000Z' }, now), 'pending');
  assert.equal(linkStatus({ expires_at: 'not a date' }, now), 'expired');
});

test('#39 preview-bot detection matches crawler names, not any "bot" or "preview" substring', () => {
  for (const ua of [
    'Mozilla/5.0 (Linux; Android 12; CUBOT P50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; Android 10; Robotab 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 PreviewBrowser/1.0',
  ]) {
    assert.equal(isPreviewBot(ua), false, ua);
  }
  for (const ua of [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
    'WhatsApp/2.23.20.0',
    'facebookexternalhit/1.1',
    'Twitterbot/1.0',
    'LinkedInBot/1.0',
    'Discordbot/2.0',
    'TelegramBot (like TwitterBot)',
    'Mozilla/5.0 (Macintosh) Applebot/0.1',
    'some bot 1.0',
    'Generic Crawler',
    'my-spider/2',
  ]) {
    assert.equal(isPreviewBot(ua), true, ua);
  }
});

test('#40 logger fields cannot overwrite time, level or message', () => {
  const lines = [];
  const logger = createLogger({ out: { write: (t) => lines.push(t) }, err: { write: (t) => lines.push(t) } });
  logger.warn('real message', { time: 'fake', level: 'info', message: 'fake', extra: 1 });
  const line = JSON.parse(lines[0]);
  assert.equal(line.level, 'warn');
  assert.equal(line.message, 'real message');
  assert.notEqual(line.time, 'fake');
  assert.match(line.time, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(line.extra, 1);
});

test('#42 unknown block names and categories throw instead of falling back', () => {
  assert.throws(() => blockCodec('prompt_blood'), /Unknown block/);
  assert.throws(() => blockCodec('nope'), /Unknown block/);
  assert.throws(() => toEditorModel('nope', null), /Unknown block/);
  assert.throws(() => getHealthTips('urine', 'nope'), /Unknown category/);
  assert.throws(() => getHealthTips('urine', 'constructor'), /Unknown category/);
  assert.equal(blockCodec('prompt_shared').isText, true);
  assert.equal(blockCodec('explanations').isText, false);
  assert.equal(toEditorModel('prompt_urine', null).explanations, null);
  assert.ok(toEditorModel('explanations', {}).explanations.length > 0);
  assert.equal(getHealthTips('urine', 'inconclusive').version, 'health_tips_v1');
});

test('#44 a whitespace-only reviewer note is stored as no note, and notes are trimmed', () => {
  assert.equal(validateReview('urine', { reviewer_note: '   \n\t ' }).reviewer_note, null);
  assert.equal(validateReview('urine', { reviewer_note: '  looks right  ' }).reviewer_note, 'looks right');
});
