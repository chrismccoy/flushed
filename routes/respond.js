import { NotFoundError, ValidationError } from '../lib/errors.js';
import { positiveInt } from '../lib/params.js';

export function wantsJson(req) {
  return req.accepts(['html', 'json']) === 'json';
}

export function jsonError(res, status, message) {
  return res.status(status).json({ error: message });
}

export function renderToString(res, view, locals) {
  return new Promise((resolve, reject) => {
    res.render(view, locals, (error, html) => (error ? reject(error) : resolve(html)));
  });
}

function renderInLayout(res, layout, view, locals, page = {}) {
  const fail = (error) => res.req.next(error);
  res.render(view, locals, (error, body) => {
    if (error) return fail(error);
    const send = (actions) => res.render(layout, { ...locals, page: { ...page, body, actions } });
    if (!page.actions) return send('');
    return res.render(page.actions, locals, (actionsError, actions) =>
      actionsError ? fail(actionsError) : send(actions),
    );
  });
}

export function renderInShell(res, view, locals, { actions } = {}) {
  renderInLayout(res, 'layouts/shell', view, locals, { actions });
}

export function renderPublic(res, view, locals, { front = false } = {}) {
  renderInLayout(res, 'layouts/public', view, locals, { front });
}

export function noStore(res) {
  return res.set('Cache-Control', 'no-store');
}

export function seeOther(res, path) {
  return res.redirect(303, path);
}

export function notFound(res, { api = false, message = 'Not found.' } = {}) {
  if (api) return jsonError(res, 404, message);
  const render = res.locals.user ? renderInShell : renderPublic;
  return render(res.status(404), 'pages/notfound', { title: 'Not found' });
}

export function useIdParam(router) {
  router.param('id', (req, res, next, value) => {
    const id = positiveInt(value);
    if (!id) return notFound(res);
    req.idParam = id;
    return next();
  });
}

export async function orNotFound(res, handler) {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof NotFoundError) return notFound(res);
    throw error;
  }
}

export async function withFormErrors(res, handler, rerender, { also = [] } = {}) {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof NotFoundError) return notFound(res);
    if (error instanceof ValidationError || also.some((ErrorClass) => error instanceof ErrorClass)) {
      return rerender(error.publicMessage, error);
    }
    throw error;
  }
}
