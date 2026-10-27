import { deepFreeze } from '../lib/deep-freeze.js';

export const CREDITS_PER_ANALYSIS = 1;

export const MAX_CREDIT_AMOUNT = 10000;
export const MAX_CREDIT_NOTE = 200;

export const LEDGER_REASON = deepFreeze({
  grant: 'admin_grant',
  remove: 'admin_remove',
  reserve: 'reserve',
  refund: 'refund',
});

export const canAfford = (balance) => balance >= CREDITS_PER_ANALYSIS;
