import { delegateMethods } from '../lib/delegate.js';
import { validateReview } from '../domain/review.js';
import { NotFoundError } from '../lib/errors.js';


export function createReviewService({ analyses }) {
  function review(id, input) {
    const row = analyses.byId(id);
    if (!row) throw new NotFoundError('Analysis not found');
    const saved = analyses.review(id, validateReview(row.sample_type, input));
    if (!saved) throw new NotFoundError('Analysis not found');
    return saved;
  }

  return {
    review,
    ...delegateMethods(analyses, ['promptPairs', 'evaluationRows']),
  };
}
