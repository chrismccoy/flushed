import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from '../helpers/db.js';
import { insertBareUser } from '../helpers/fixtures.js';
import { createCreditsRepository } from '../../db/credits.repository.js';
import { createCreditsService } from '../../services/credits.service.js';
import { MAX_CREDIT_AMOUNT, MAX_CREDIT_NOTE } from '../../domain/credits.js';
import { ValidationError } from '../../lib/errors.js';

function setup() {
  const db = freshDb();
  const userId = insertBareUser(db, { email: 'u@x.co' });
  const credits = createCreditsRepository(db);
  return { service: createCreditsService({ credits }), credits, userId };
}

test('grant and remove from form strings; the note is trimmed and kept', () => {
  const { service, credits, userId } = setup();
  assert.deepEqual(service.adjust({ userId, action: 'grant', amount: ' 5 ', note: '  welcome  ', actorId: null }), {
    kind: 'grant',
    amount: 5,
    emptied: false,
  });
  assert.equal(credits.balance(userId), 5);
  assert.equal(credits.ledger(userId).at(-1).note, 'welcome');
  assert.deepEqual(service.adjust({ userId, action: 'remove', amount: '2', note: '', actorId: null }), {
    kind: 'remove',
    amount: 2,
    emptied: false,
  });
  assert.equal(credits.balance(userId), 3);
  assert.equal(credits.ledger(userId).at(-1).note, null);
});

test('bad action, amount or note is a ValidationError and changes nothing', () => {
  const { service, credits, userId } = setup();
  for (const input of [
    { action: 'steal', amount: '1' },
    { action: 'grant', amount: '0' },
    { action: 'grant', amount: '1.5' },
    { action: 'grant', amount: '-3' },
    { action: 'grant', amount: String(MAX_CREDIT_AMOUNT + 1) },
    { action: 'grant', amount: 'lots' },
    { action: 'grant', amount: '1', note: 'n'.repeat(MAX_CREDIT_NOTE + 1) },
  ]) {
    assert.throws(() => service.adjust({ userId, actorId: null, ...input }), ValidationError, JSON.stringify(input));
  }
  assert.equal(credits.balance(userId), 0);
  service.adjust({ userId, action: 'grant', amount: String(MAX_CREDIT_AMOUNT), actorId: null });
  assert.equal(credits.balance(userId), MAX_CREDIT_AMOUNT);
});

test('a removal reports the credits actually removed, flags a capped removal as emptied and refuses an empty balance', () => {
  const { service, credits, userId } = setup();
  assert.throws(
    () => service.adjust({ userId, action: 'remove', amount: '3', actorId: null }),
    (error) => error instanceof ValidationError && /no credits to remove/.test(error.publicMessage),
  );
  assert.equal(credits.ledger(userId).length, 0);
  service.adjust({ userId, action: 'grant', amount: '2', actorId: null });
  assert.deepEqual(service.adjust({ userId, action: 'remove', amount: '5', actorId: null }), {
    kind: 'remove',
    amount: 2,
    emptied: true,
  });
  assert.equal(credits.balance(userId), 0);
});
