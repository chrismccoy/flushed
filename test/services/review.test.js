import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from '../helpers/db.js';
import { analysisRow, insertBareUser } from '../helpers/fixtures.js';
import { createAnalysesRepository } from '../../db/analyses.repository.js';
import { createReviewService } from '../../services/review.service.js';
import { validateReview } from '../../domain/review.js';
import { MAX_REVIEW_NOTE } from '../../domain/limits.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';

test('validateReview normalizes form values', () => {
  assert.deepEqual(validateReview('urine', { reference_label: '', reviewer_correct: '', reviewer_note: '' }), {
    reference_label: null,
    reviewer_correct: null,
    reviewer_note: null,
  });
  assert.deepEqual(
    validateReview('stool', { reference_label: 'brown', reviewer_correct: 'false', reviewer_note: 'ok' }),
    {
      reference_label: 'brown',
      reviewer_correct: false,
      reviewer_note: 'ok',
    },
  );
  assert.equal(validateReview('urine', { reviewer_correct: 'true' }).reviewer_correct, true);
  assert.equal(validateReview('urine', { reviewer_correct: true }).reviewer_correct, true);
});

test('validateReview rejects a label from the other sample type, an unknown verdict and a long note', () => {
  assert.throws(
    () => validateReview('stool', { reference_label: 'amber' }),
    (e) => e instanceof ValidationError && e.message === "That label isn't valid for this sample type.",
  );
  assert.throws(() => validateReview('urine', { reviewer_correct: 'maybe' }), /Choose correct, incorrect or not set/);
  assert.throws(
    () => validateReview('urine', { reviewer_note: 'x'.repeat(MAX_REVIEW_NOTE + 1) }),
    (e) => e instanceof ValidationError && e.message === `Note is too long (max ${MAX_REVIEW_NOTE} characters).`,
  );
  assert.equal(
    validateReview('urine', { reviewer_note: 'x'.repeat(MAX_REVIEW_NOTE) }).reviewer_note.length,
    MAX_REVIEW_NOTE,
  );
});

test('the review service saves a valid review, refuses invalid ones and 404s a missing or trashed result', () => {
  const db = freshDb();
  const at = '2026-02-03T04:05:06.000Z';
  const analyses = createAnalysesRepository(db, { now: () => new Date(at) });
  const service = createReviewService({ analyses });
  const uid = insertBareUser(db, { email: 'u@x.co' });
  const id = analyses.insert(
    analysisRow(uid, {
      source: 'front',
      classification: 'amber',
      prompt_version: 'code:urine_color_v2',
      instructions_sha256: 'a'.repeat(64),
    }),
  );
  const saved = service.review(id, { reference_label: 'amber', reviewer_correct: 'true', reviewer_note: '' });
  assert.equal(saved.reference_label, 'amber');
  assert.equal(saved.reviewer_correct, true);
  assert.equal(saved.reviewer_note, null);
  assert.equal(saved.reviewed_at, at, 'reviewed_at comes from the repository clock');
  assert.throws(() => service.review(id, { reference_label: 'light_brown' }), ValidationError);
  assert.equal(analyses.byId(id).reference_label, 'amber', 'a refused review changes nothing');
  assert.throws(() => service.review(9999, {}), NotFoundError);
  assert.equal(analyses.trashOwned(id, uid), true);
  assert.equal(analyses.byIdIncludingTrashed(id).deleted_at, at, 'deleted_at defaults to the repository clock');
  assert.throws(() => service.review(id, {}), NotFoundError);
});
