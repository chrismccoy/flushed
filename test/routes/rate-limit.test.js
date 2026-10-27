import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimitRepository } from '../../db/rate-limit.repository.js';
import { createRateLimiter } from '../../lib/rate-limit.js';
import { rateLimit } from '../../routes/rate-limit.js';
import { freshDb } from '../helpers/db.js';
import { fakeResponse } from '../helpers/fake-response.js';

test('rateLimit middleware answers 429 with Retry-After', () => {
  const db = freshDb();
  const limiter = createRateLimiter({
    repository: createRateLimitRepository(db),
    windowMs: 1000,
    max: 1,
    now: () => new Date(5),
  });
  const mw = rateLimit({ limiter, key: () => 'a' });
  const run = () => {
    const { res, out } = fakeResponse();
    out.nexted = false;
    mw({}, res, () => {
      out.nexted = true;
    });
    return out;
  };
  assert.equal(run().nexted, true);
  const second = run();
  assert.equal(second.status, 429);
  assert.equal(second.nexted, false);
  assert.ok(second.headers['Retry-After']);
});
