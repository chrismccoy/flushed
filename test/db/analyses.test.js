import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnalysesRepository } from '../../db/analyses.repository.js';
import { createCreditsRepository } from '../../db/credits.repository.js';
import { createJobsRepository } from '../../db/jobs.repository.js';
import { getHealthTips } from '../../domain/health-tips.js';
import { freshDb } from '../helpers/db.js';
import { insertAnalysis, insertBareUser } from '../helpers/fixtures.js';

function setup() {
  const db = freshDb();
  const alice = insertBareUser(db, { email: 'alice@example.com' });
  const bob = insertBareUser(db, { email: 'bob@example.com', role: 'admin' });
  return { db, repo: createAnalysesRepository(db), alice, bob };
}

const deletedAt = (db, id) => db.prepare('SELECT deleted_at FROM analyses WHERE id = ?').get(id)?.deleted_at;

test('trashOwned stamps deleted_at for the owner only, once', () => {
  const { db, repo, alice, bob } = setup();
  const id = insertAnalysis(db, alice);
  assert.equal(repo.trashOwned(id, bob), false, "another user's id is refused");
  assert.equal(deletedAt(db, id), null);
  assert.equal(repo.trashOwned(id, alice), true);
  assert.match(deletedAt(db, id), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(repo.trashOwned(id, alice), false, 'already trashed');
  assert.equal(repo.trashOwned(99999, alice), false, 'unknown id');
});

test('trashById stamps deleted_at for any owner, once (the admin Trash move)', () => {
  const { db, repo, alice } = setup();
  const id = insertAnalysis(db, alice);
  assert.equal(repo.trashById(id, new Date('2026-01-02T03:04:05.006Z')), true);
  assert.equal(deletedAt(db, id), '2026-01-02T03:04:05.006Z');
  assert.equal(repo.trashById(id), false, 'already trashed');
  assert.equal(repo.trashById(99999), false, 'unknown id');
});

test('trashOwned uses the given clock', () => {
  const { db, repo, alice } = setup();
  const id = insertAnalysis(db, alice);
  repo.trashOwned(id, alice, new Date('2026-01-02T03:04:05.006Z'));
  assert.equal(deletedAt(db, id), '2026-01-02T03:04:05.006Z');
});

test('a trashed result is hidden from every read, including admin reads, counts and evaluation', () => {
  const { db, repo, alice, bob } = setup();
  const keep = insertAnalysis(db, alice);
  const gone = insertAnalysis(db, alice, { shared_ref: 'admin:v7' });
  const stoolGone = insertAnalysis(db, alice, { sampleType: 'stool' });
  const bobs = insertAnalysis(db, bob);
  repo.review(gone, { reference_label: 'pale_yellow', reviewer_correct: true });
  assert.equal(repo.trashOwned(gone, alice), true);
  assert.equal(repo.trashOwned(stoolGone, alice), true);

  assert.equal(repo.byId(gone), null);
  assert.ok(repo.byId(keep));
  assert.deepEqual(
    repo.forUser(alice).map((r) => r.id),
    [keep],
  );
  assert.deepEqual(repo.forUser(alice, { sampleType: 'stool' }), []);
  assert.deepEqual(
    repo.all({ limit: 100 }).map((r) => r.id),
    [bobs, keep],
  );
  assert.deepEqual(
    repo.all({ userId: alice }).map((r) => r.id),
    [keep],
  );
  assert.deepEqual(repo.all({ sampleType: 'stool' }), []);
  assert.deepEqual(repo.countBySampleType(), [{ sample_type: 'urine', n: 2 }]);
  assert.equal(repo.evaluationRows({ sampleType: 'urine' }).length, 2);
  assert.equal(repo.evaluationRows({ sampleType: 'urine' }).filter((r) => r.reference_label).length, 0);
  assert.deepEqual(repo.evaluationRows({ sampleType: 'urine', promptPair: 'admin:v7|code:urine_color_v2' }), []);
  assert.deepEqual(repo.evaluationRows({ sampleType: 'stool' }), []);
  assert.deepEqual(repo.promptPairs('urine'), ['code:shared_rules_v2|code:urine_color_v2']);
  assert.deepEqual(repo.promptPairs('stool'), []);
  assert.equal(repo.review(gone, { reference_label: null }), null);
});

test('byIdIncludingTrashed reads live and trashed rows', () => {
  const { db, repo, alice } = setup();
  const id = insertAnalysis(db, alice);
  assert.equal(repo.byIdIncludingTrashed(id).deleted_at, null);
  repo.trashOwned(id, alice);
  const row = repo.byIdIncludingTrashed(id);
  assert.equal(row.id, id);
  assert.ok(row.deleted_at);
  assert.equal(row.sample_detected, true, 'hydrated');
  assert.equal(repo.byIdIncludingTrashed(99999), null);
});

test('restoreOwned brings a result back everywhere with its review label; owner and trashed only', () => {
  const { db, repo, alice, bob } = setup();
  const id = insertAnalysis(db, alice, { shared_ref: 'admin:v3' });
  repo.review(id, { reference_label: 'dark_yellow', reviewer_correct: false, reviewer_note: 'too dark' });
  assert.equal(repo.restoreOwned(id, alice), false, 'a live result is not restored');
  repo.trashOwned(id, alice);
  assert.equal(repo.restoreOwned(id, bob), false, "another user's id is refused");
  assert.equal(repo.byId(id), null);
  assert.equal(repo.restoreOwned(id, alice), true);

  const row = repo.byId(id);
  assert.equal(row.deleted_at, null);
  assert.equal(row.reference_label, 'dark_yellow');
  assert.equal(row.reviewer_correct, false);
  assert.equal(row.reviewer_note, 'too dark');
  assert.deepEqual(
    repo.forUser(alice).map((r) => r.id),
    [id],
  );
  assert.deepEqual(
    repo.all().map((r) => r.id),
    [id],
  );
  assert.deepEqual(repo.countBySampleType(), [{ sample_type: 'urine', n: 1 }]);
  assert.deepEqual(repo.evaluationRows({ sampleType: 'urine', promptPair: 'admin:v3|code:urine_color_v2' }), [
    { sample_type: 'urine', classification: 'pale_yellow', reference_label: 'dark_yellow' },
  ]);
  assert.deepEqual(repo.promptPairs('urine'), ['admin:v3|code:urine_color_v2']);
  assert.equal(repo.countTrashed(alice), 0);
});

test('purgeOwned deletes only a trashed result of the owner', () => {
  const { db, repo, alice, bob } = setup();
  const live = insertAnalysis(db, alice);
  const trashed = insertAnalysis(db, alice);
  const bobsTrashed = insertAnalysis(db, bob);
  repo.trashOwned(trashed, alice);
  repo.trashOwned(bobsTrashed, bob);

  assert.equal(repo.purgeOwned(live, alice), false, 'a live result is never purged');
  assert.equal(deletedAt(db, live), null);
  assert.equal(repo.purgeOwned(bobsTrashed, alice), false, "another user's trashed result is refused");
  assert.ok(deletedAt(db, bobsTrashed));
  assert.equal(repo.purgeOwned(trashed, alice), true);
  assert.equal(deletedAt(db, trashed), undefined, 'row is gone');
  assert.equal(repo.purgeOwned(trashed, alice), false, 'already gone');
});

test('purging nulls the job and ledger references but keeps the spent credit', () => {
  const { db, repo, alice } = setup();
  const id = insertAnalysis(db, alice);
  const jobs = createJobsRepository(db);
  const job = jobs.insert({ userId: alice, sampleType: 'urine' });
  jobs.setRunning(job);
  jobs.setDone(job, id);
  const credits = createCreditsRepository(db);
  credits.grant({ userId: alice, amount: 1 });
  const entry = credits.reserve(alice);
  credits.attachAnalysis(entry, id);
  repo.trashOwned(id, alice);
  assert.equal(
    db.prepare('SELECT analysis_id FROM jobs WHERE id = ?').get(job).analysis_id,
    id,
    'trash keeps the job link',
  );
  repo.purgeOwned(id, alice);
  assert.equal(db.prepare('SELECT analysis_id FROM jobs WHERE id = ?').get(job).analysis_id, null);
  const ledger = db.prepare('SELECT delta, analysis_id FROM credit_ledger WHERE id = ?').get(entry);
  assert.deepEqual({ ...ledger }, { delta: -1, analysis_id: null });
});

test("emptyTrash deletes all of the owner's trashed results and nothing else", () => {
  const { db, repo, alice, bob } = setup();
  const live = insertAnalysis(db, alice);
  const t1 = insertAnalysis(db, alice);
  const t2 = insertAnalysis(db, alice, { sampleType: 'stool' });
  const bobsTrashed = insertAnalysis(db, bob);
  repo.trashOwned(t1, alice);
  repo.trashOwned(t2, alice);
  repo.trashOwned(bobsTrashed, bob);

  assert.equal(repo.emptyTrash(alice), 2);
  assert.equal(deletedAt(db, t1), undefined);
  assert.equal(deletedAt(db, t2), undefined);
  assert.equal(deletedAt(db, live), null);
  assert.ok(deletedAt(db, bobsTrashed));
  assert.equal(repo.emptyTrash(alice), 0);
  assert.equal(repo.countTrashed(bob), 1);
});

test('trashedForUser lists own trashed results, newest trashed first, with keyset paging', () => {
  const { db, repo, alice, bob } = setup();
  const ids = [];
  for (let i = 0; i < 4; i += 1) ids.push(insertAnalysis(db, alice));
  const live = insertAnalysis(db, alice);
  const bobs = insertAnalysis(db, bob);
  repo.trashOwned(ids[1], alice, new Date('2026-10-01T00:00:00.000Z'));
  repo.trashOwned(ids[3], alice, new Date('2026-10-01T00:00:00.000Z'));
  repo.trashOwned(ids[0], alice, new Date('2026-10-02T00:00:00.000Z'));
  repo.trashOwned(ids[2], alice, new Date('2026-10-03T00:00:00.000Z'));
  repo.trashOwned(bobs, bob);

  const order = [ids[2], ids[0], ids[3], ids[1]];
  assert.deepEqual(
    repo.trashedForUser(alice).map((r) => r.id),
    order,
  );
  assert.ok(!repo.trashedForUser(alice).some((r) => r.id === live));
  assert.deepEqual(
    repo.trashedForUser(alice, { limit: 2 }).map((r) => r.id),
    order.slice(0, 2),
  );
  assert.deepEqual(
    repo.trashedForUser(alice, { beforeId: ids[0], limit: 2 }).map((r) => r.id),
    order.slice(2, 4),
  );
  assert.deepEqual(
    repo.trashedForUser(alice, { beforeId: ids[3] }).map((r) => r.id),
    [ids[1]],
  );
  assert.deepEqual(repo.trashedForUser(alice, { beforeId: ids[1] }), []);
  assert.deepEqual(repo.trashedForUser(alice, { beforeId: live }), [], 'a cursor outside the trash gives no page');
  assert.deepEqual(repo.trashedForUser(alice, { beforeId: bobs }), [], "another user's row is not a cursor");
  assert.deepEqual(
    repo.trashedForUser(alice, { beforeId: 'abc' }).map((r) => r.id),
    order,
  );
  assert.deepEqual(
    repo.trashedForUser(bob).map((r) => r.id),
    [bobs],
  );
  assert.equal(repo.trashedForUser(alice)[0].sample_detected, true, 'hydrated');
  assert.throws(() => repo.trashedForUser(null), Error);
});

test("countTrashed counts only the user's trashed results", () => {
  const { db, repo, alice, bob } = setup();
  assert.equal(repo.countTrashed(alice), 0);
  const a = insertAnalysis(db, alice);
  const b = insertAnalysis(db, alice);
  insertAnalysis(db, alice);
  const c = insertAnalysis(db, bob);
  repo.trashOwned(a, alice);
  repo.trashOwned(b, alice);
  repo.trashOwned(c, bob);
  assert.equal(repo.countTrashed(alice), 2);
  assert.equal(repo.countTrashed(bob), 1);
});

test('purgeTrashedBefore deletes results trashed before the cutoff and leaves newer and live rows', () => {
  const { db, repo, alice, bob } = setup();
  const old = insertAnalysis(db, alice);
  const oldBob = insertAnalysis(db, bob);
  const edge = insertAnalysis(db, alice);
  const recent = insertAnalysis(db, alice);
  const live = insertAnalysis(db, alice);
  repo.trashOwned(old, alice, new Date('2026-09-01T00:00:00.000Z'));
  repo.trashOwned(oldBob, bob, new Date('2026-09-20T12:00:00.000Z'));
  repo.trashOwned(edge, alice, new Date('2026-09-27T00:00:00.000Z'));
  repo.trashOwned(recent, alice, new Date('2026-10-26T00:00:00.000Z'));

  assert.equal(repo.purgeTrashedBefore('2026-09-27T00:00:00.000Z'), 2);
  assert.equal(deletedAt(db, old), undefined);
  assert.equal(deletedAt(db, oldBob), undefined);
  assert.ok(deletedAt(db, edge), 'trashed exactly at the cutoff is kept');
  assert.ok(deletedAt(db, recent));
  assert.equal(deletedAt(db, live), null);
  assert.equal(repo.purgeTrashedBefore('2026-09-27T00:00:00.000Z'), 0);
});

test('the repository stores a review as given and returns null for a missing row', () => {
  const { db, repo, alice } = setup();
  const id = insertAnalysis(db, alice, { sampleType: 'stool' });
  const done = repo.review(id, { reference_label: 'brown', reviewer_correct: false, reviewer_note: 'ok' });
  assert.equal(done.reference_label, 'brown');
  assert.equal(done.reviewer_correct, false);
  assert.equal(done.reviewer_note, 'ok');
  assert.ok(done.reviewed_at);
  const cleared = repo.review(id, { reference_label: null, reviewer_correct: null, reviewer_note: null });
  assert.equal(cleared.reference_label, null);
  assert.equal(cleared.reviewer_correct, null);
  assert.equal(repo.review(9999, {}), null);
});

test('trashOwned refuses other users; purgeOwned removes it for good', () => {
  const { db, repo, alice, bob } = setup();
  const id = insertAnalysis(db, alice);
  assert.equal(repo.trashOwned(id, bob), false);
  assert.ok(repo.byId(id));
  assert.equal(repo.trashOwned(id, alice), true);
  assert.equal(repo.byId(id), null);
  assert.ok(repo.byIdIncludingTrashed(id));
  assert.equal(repo.purgeOwned(id, bob), false);
  assert.equal(repo.purgeOwned(id, alice), true);
  assert.equal(repo.byIdIncludingTrashed(id), null);
});

test('pagination, filters, evaluationRows and promptPairs', () => {
  const { db, repo, alice, bob } = setup();
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push(insertAnalysis(db, alice));
  ids.push(insertAnalysis(db, bob, { sampleType: 'stool', sample_ref: 'admin:v1' }));
  assert.deepEqual(
    repo.forUser(alice, {}).map((r) => r.id),
    [ids[2], ids[1], ids[0]],
  );
  assert.deepEqual(
    repo.forUser(alice, { beforeId: ids[2], limit: 1 }).map((r) => r.id),
    [ids[1]],
  );
  assert.deepEqual(
    repo.all({ sampleType: 'stool' }).map((r) => r.id),
    [ids[3]],
  );
  assert.deepEqual(
    repo.all({ userId: bob }).map((r) => r.id),
    [ids[3]],
  );
  assert.equal(repo.all({ limit: 1000 }).length, 4);
  assert.deepEqual(repo.promptPairs('stool'), ['code:shared_rules_v2|admin:v1']);
  assert.equal(repo.evaluationRows({ sampleType: 'urine' }).length, 3);
  assert.equal(
    repo.evaluationRows({ sampleType: 'stool', promptPair: 'code:shared_rules_v2|code:stool_color_v2' }).length,
    0,
  );
  assert.deepEqual(
    Object.keys(repo.evaluationRows({ sampleType: 'stool', promptPair: 'code:shared_rules_v2|admin:v1' })[0]).sort(),
    ['classification', 'reference_label', 'sample_type'],
  );
});

test('forUser throws when userId is nullish', () => {
  const { repo } = setup();
  assert.throws(() => repo.forUser(undefined, {}), Error);
  assert.throws(() => repo.forUser(null, {}), Error);
});

test('beforeId must be exactly a positive integer, otherwise it is ignored', () => {
  const { db, repo, alice } = setup();
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push(insertAnalysis(db, alice));
  const page = (beforeId) => repo.forUser(alice, { beforeId }).map((r) => r.id);
  assert.deepEqual(page(String(ids[2])), [ids[1], ids[0]]);
  assert.deepEqual(page('abc'), [ids[2], ids[1], ids[0]]);
  assert.deepEqual(page('-5'), [ids[2], ids[1], ids[0]]);
  assert.deepEqual(page(0), [ids[2], ids[1], ids[0]]);
  assert.deepEqual(page('1 OR 1=1'), [ids[2], ids[1], ids[0]], 'partly numeric text is ignored, not parsed as 1');
});

test('health_tips round-trips as JSON and stays null when absent', () => {
  const { db, repo, alice } = setup();
  const tips = getHealthTips('urine', 'pink_red');
  const withTips = insertAnalysis(db, alice, { health_tips: tips });
  const without = insertAnalysis(db, alice);
  assert.deepEqual(repo.byId(withTips).health_tips, tips);
  assert.equal(repo.byId(without).health_tips, null);
  assert.equal(repo.trashOwned(withTips, alice), true);
  assert.deepEqual(repo.byIdIncludingTrashed(withTips).health_tips, tips);
});
