import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  jsonError,
  noStore,
  notFound,
  orNotFound,
  renderInShell,
  renderPublic,
  renderToString,
  useIdParam,
  withFormErrors,
} from '../../routes/respond.js';
import { InvalidCredentialsError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { fakeResponse } from '../helpers/fake-response.js';

function fakeRes() {
  const { res, out } = fakeResponse();
  return { res, rendered: () => out.view };
}

test('returns a promise of the handler result when nothing is thrown, for a sync handler too', async () => {
  const { res } = fakeRes();
  const result = withFormErrors(
    res,
    () => 'ok',
    () => 'rerendered',
  );
  assert.ok(result instanceof Promise);
  assert.equal(await result, 'ok');
});

test('a ValidationError re-renders with its public message; NotFoundError is a 404', async () => {
  const { res, rendered } = fakeRes();
  assert.equal(
    await withFormErrors(
      res,
      () => {
        throw new ValidationError('Bad value.');
      },
      (message) => `form:${message}`,
    ),
    'form:Bad value.',
  );
  await withFormErrors(
    res,
    () => {
      throw new NotFoundError('gone');
    },
    () => 'no',
  );
  assert.equal(rendered(), 'pages/notfound');
});

test('orNotFound passes the result through, answers 404 for NotFoundError and rethrows the rest', async () => {
  const { res, rendered } = fakeRes();
  const result = orNotFound(res, () => 'ok');
  assert.ok(result instanceof Promise);
  assert.equal(await result, 'ok');
  assert.equal(rendered(), null);
  await orNotFound(res, () => {
    throw new NotFoundError('gone');
  });
  assert.equal(rendered(), 'pages/notfound');
  await assert.rejects(
    orNotFound(res, () => {
      throw new ValidationError('not a 404');
    }),
    ValidationError,
  );
  await assert.rejects(
    orNotFound(res, async () => {
      throw new TypeError('bug');
    }),
    TypeError,
  );
});

test('other errors propagate as a rejection, from sync and async handlers', async () => {
  const { res } = fakeRes();
  await assert.rejects(
    withFormErrors(
      res,
      () => {
        throw new TypeError('bug');
      },
      () => 'no',
    ),
    TypeError,
  );
  await assert.rejects(
    withFormErrors(
      res,
      async () => {
        throw new TypeError('bug');
      },
      () => 'no',
    ),
    TypeError,
  );
  assert.equal(
    await withFormErrors(
      res,
      async () => {
        throw new ValidationError('Async bad.');
      },
      (m) => m,
    ),
    'Async bad.',
  );
});

test('errors listed in `also` re-render with their public message and the error itself', async () => {
  const { res } = fakeRes();
  const thrown = new InvalidCredentialsError('wrong password for user 1');
  const seen = await withFormErrors(
    res,
    async () => {
      throw thrown;
    },
    (message, error) => ({ message, error }),
    { also: [InvalidCredentialsError] },
  );
  assert.deepEqual(seen, { message: 'Incorrect email or password.', error: thrown });
  await assert.rejects(
    withFormErrors(
      res,
      async () => {
        throw new InvalidCredentialsError('not listed');
      },
      () => 'no',
    ),
    InvalidCredentialsError,
  );
});

test('noStore sets Cache-Control: no-store and returns the response', () => {
  const headers = {};
  const res = {
    set(name, value) {
      headers[name] = value;
      return this;
    },
  };
  assert.equal(noStore(res), res);
  assert.deepEqual(headers, { 'Cache-Control': 'no-store' });
});

test('useIdParam: a positive whole :id is parsed onto req.idParam; anything else is the standard 404', () => {
  const handlers = {};
  useIdParam({ param: (name, handler) => (handlers[name] = handler) });
  const run = (value) => {
    const { res, out } = fakeResponse();
    const req = {};
    let nextCalled = false;
    handlers.id(req, res, () => (nextCalled = true), value);
    return { req, out, nextCalled };
  };
  const ok = run('12');
  assert.equal(ok.nextCalled, true);
  assert.equal(ok.req.idParam, 12);
  assert.equal(ok.out.view, null);
  for (const bad of ['0', '-3', 'abc', '1.5', '012']) {
    const refused = run(bad);
    assert.equal(refused.nextCalled, false, bad);
    assert.equal(refused.out.status, 404, bad);
    assert.equal(refused.out.view, 'pages/notfound', bad);
  }
});

test('jsonError sends { error } with the status', () => {
  const { res, out } = fakeResponse();
  assert.equal(jsonError(res, 418, 'Short and stout.'), res);
  assert.equal(out.status, 418);
  assert.deepEqual(out.body, { error: 'Short and stout.' });
});

test('renderToString resolves with the HTML and rejects with the render error', async () => {
  const res = {
    render(view, locals, done) {
      if (view === 'bad') return done(new Error('template broke'));
      return done(null, `<p>${view}:${locals.name}</p>`);
    },
  };
  assert.equal(await renderToString(res, 'partials/x', { name: 'a' }), '<p>partials/x:a</p>');
  await assert.rejects(renderToString(res, 'bad', {}), /template broke/);
});

function layoutRes(broken = []) {
  const renders = [];
  const errors = [];
  const res = {
    locals: {},
    req: { next: (error) => errors.push(error) },
    status(code) {
      this.statusCode = code;
      return this;
    },
    render(view, locals, done) {
      renders.push([view, locals]);
      if (!done) return undefined;
      if (broken.includes(view)) return done(new Error(`${view} broke`));
      return done(null, `<${view}>`);
    },
  };
  return { res, renders, errors };
}

test('renderInShell renders the page view and its heading actions, then the shell around them', () => {
  const { res, renders, errors } = layoutRes();
  renderInShell(res, 'pages/x', { title: 'X' }, { actions: 'partials/head-actions/x' });
  assert.deepEqual(
    renders.map(([view]) => view),
    ['pages/x', 'partials/head-actions/x', 'layouts/shell'],
  );
  assert.deepEqual(renders[1][1], { title: 'X' }, 'the actions get the page locals');
  assert.equal(renders[2][1].title, 'X', 'the layout gets the page locals');
  assert.deepEqual(renders[2][1].page, { body: '<pages/x>', actions: '<partials/head-actions/x>' });
  assert.deepEqual(errors, []);

  const plain = layoutRes();
  renderInShell(plain.res, 'pages/y', { title: 'Y' });
  assert.deepEqual(
    plain.renders.map(([view]) => view),
    ['pages/y', 'layouts/shell'],
  );
  assert.deepEqual(plain.renders[1][1].page, { body: '<pages/y>', actions: '' });
});

test('renderPublic wraps the page view in the public layout, centred unless front', () => {
  const centred = layoutRes();
  renderPublic(centred.res, 'pages/login', { title: 'Sign in' });
  assert.deepEqual(centred.renders[1][0], 'layouts/public');
  assert.deepEqual(centred.renders[1][1].page, { front: false, body: '<pages/login>', actions: '' });
  const front = layoutRes();
  renderPublic(front.res, 'pages/front', { title: 'Analyze' }, { front: true });
  assert.equal(front.renders[1][1].page.front, true);
});

test('a page view or heading actions that fail to render go to the error handler, with no layout sent', () => {
  for (const broken of ['pages/x', 'partials/head-actions/x']) {
    const { res, renders, errors } = layoutRes([broken]);
    renderInShell(res, 'pages/x', {}, { actions: 'partials/head-actions/x' });
    assert.equal(errors.length, 1, broken);
    assert.match(errors[0].message, /broke/);
    assert.ok(!renders.some(([view]) => view.startsWith('layouts/')), broken);
  }
});

test('notFound: the 404 page in the shell when signed in, else in the public layout', () => {
  const signedIn = layoutRes();
  signedIn.res.locals.user = { id: 1 };
  notFound(signedIn.res);
  assert.equal(signedIn.res.statusCode, 404);
  assert.deepEqual(
    signedIn.renders.map(([view]) => view),
    ['pages/notfound', 'layouts/shell'],
  );
  const anonymous = layoutRes();
  notFound(anonymous.res);
  assert.equal(anonymous.res.statusCode, 404);
  assert.deepEqual(
    anonymous.renders.map(([view]) => view),
    ['pages/notfound', 'layouts/public'],
  );
});
