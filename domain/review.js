import { categoriesFor } from './categories.js';
import { ValidationError } from '../lib/errors.js';
import { isBlank } from '../lib/params.js';
import { MAX_REVIEW_NOTE } from './limits.js';

export function validateReview(sampleType, { reference_label, reviewer_correct, reviewer_note } = {}) {
  const label = isBlank(reference_label) ? null : reference_label;
  if (label !== null && !categoriesFor(sampleType).includes(label)) {
    throw new ValidationError("That label isn't valid for this sample type.");
  }
  let correct;
  if (isBlank(reviewer_correct)) correct = null;
  else if (reviewer_correct === true || reviewer_correct === 'true') correct = true;
  else if (reviewer_correct === false || reviewer_correct === 'false') correct = false;
  else throw new ValidationError('Choose correct, incorrect or not set.');
  const trimmed = isBlank(reviewer_note) ? '' : String(reviewer_note).trim();
  const note = trimmed === '' ? null : trimmed;
  if (note !== null && note.length > MAX_REVIEW_NOTE) {
    throw new ValidationError(`Note is too long (max ${MAX_REVIEW_NOTE} characters).`);
  }
  return { reference_label: label, reviewer_correct: correct, reviewer_note: note };
}
