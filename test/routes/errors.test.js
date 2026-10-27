import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorHandler } from '../../routes/errors.js';
import { GENERIC_ERROR_MESSAGE } from '../../lib/errors.js';
import { NotFoundError } from '../../lib/errors.js';
import { fakeResponse } from '../helpers/fake-response.js';

function render(error) {
  const { res, out } = fakeResponse();
  const req = { method: 'GET', path: '/admin/results', accepts: () => 'html' };
  errorHandler({ error: () => {} })(error, req, res, () => {});
  return out;
}

test('an unexpected error on a page says "Something went wrong", not "analyzing your photo"', () => {
  const out = render(new ReferenceError('notice is not defined'));
  assert.equal(out.status, 500);
  assert.equal(out.view, 'pages/error');
  assert.equal(out.locals.message, GENERIC_ERROR_MESSAGE);
  assert.doesNotMatch(out.locals.message, /photo/);
});

test('AppError copy is still shown as is', () => {
  const error = new NotFoundError('x');
  const out = render(error);
  assert.equal(out.status, error.publicStatus);
  assert.equal(out.locals.message, error.publicMessage);
});
