import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from '../helpers/db.js';
import { createJobsRepository } from '../../db/jobs.repository.js';
import { insertBareUser } from '../helpers/fixtures.js';

function setup() {
  const db = freshDb();
  const userId = insertBareUser(db, { email: 'j@example.com' });
  const jobs = createJobsRepository(db);
  return { jobs, id: jobs.insert({ userId, sampleType: 'urine' }) };
}

test('a job moves pending → running → done and reports each change', () => {
  const { jobs, id } = setup();
  assert.equal(jobs.setRunning(id), true);
  assert.equal(jobs.byId(id).status, 'running');
  assert.equal(jobs.setDone(id, null), true);
  assert.equal(jobs.byId(id).status, 'done');
});

test('a finished job cannot be overwritten by a late update', () => {
  const { jobs, id } = setup();
  jobs.setRunning(id);
  jobs.setFailed(id, 'Interrupted by restart; credit refunded.');
  assert.equal(jobs.setDone(id, null), false);
  assert.equal(jobs.setRunning(id), false);
  assert.equal(jobs.setFailed(id, 'other'), false);
  const row = jobs.byId(id);
  assert.equal(row.status, 'failed');
  assert.equal(row.error, 'Interrupted by restart; credit refunded.');
  assert.equal(row.analysis_id, null);
});

test('a done job stays done', () => {
  const { jobs, id } = setup();
  jobs.setRunning(id);
  jobs.setDone(id, null);
  assert.equal(jobs.setFailed(id, 'late'), false);
  assert.equal(jobs.byId(id).status, 'done');
  assert.equal(jobs.byId(id).error, null);
});

test('a pending job can fail without running first (dropped or recovered)', () => {
  const { jobs, id } = setup();
  assert.equal(jobs.setFailed(id, 'Cancelled because the account is no longer active.'), true);
  assert.equal(jobs.byId(id).status, 'failed');
});
