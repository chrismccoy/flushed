import { delegateMethods } from '../lib/delegate.js';
import { boundedText, wholeNumberOrBlank } from '../lib/params.js';
import { ValidationError } from '../lib/errors.js';
import { MAX_CREDIT_AMOUNT, MAX_CREDIT_NOTE } from '../domain/credits.js';


export function createCreditsService({ credits }) {
  function adjust({ userId, action, amount, note, actorId }) {
    const kind = String(action ?? '');
    if (kind !== 'grant' && kind !== 'remove') throw new ValidationError('Choose grant or remove.');
    const amountMessage = `Enter a whole number of credits from 1 to ${MAX_CREDIT_AMOUNT}.`;
    const count = wholeNumberOrBlank(amount, amountMessage);
    if (count === null || count < 1 || count > MAX_CREDIT_AMOUNT) throw new ValidationError(amountMessage);
    const text = boundedText(note, MAX_CREDIT_NOTE, `Keep the note to ${MAX_CREDIT_NOTE} characters or fewer.`);
    if (kind === 'grant') {
      credits.grant({ userId, amount: count, actorId, note: text || null });
      return { kind, amount: count, emptied: false };
    }
    const removed = credits.remove({ userId, amount: count, actorId, note: text || null });
    if (removed === 0) throw new ValidationError('This user has no credits to remove.');
    return { kind, amount: removed, emptied: removed < count };
  }

  return {
    adjust,
    ...delegateMethods(credits, ['balance', 'balances', 'ledger', 'totals']),
  };
}
