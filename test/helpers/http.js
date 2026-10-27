import { createApp } from '../../server.js';
import { syncEnvAdmin } from '../../app/env-admin-sync.js';
import { startStubOpenAI } from './stub-openai.js';
import { buildContext, insertUser } from './context.js';
import { TEST_PASSWORD } from './constants.js';
import { UPLOAD_PATHS } from '../../routes/upload-paths.js';
import { PATHS } from '../../config/paths.js';

export function cookiesFrom(res) {
  const out = {};
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(';');
    const index = pair.indexOf('=');
    out[pair.slice(0, index).trim()] = pair.slice(index + 1).trim();
  }
  return out;
}

export function setCookieLine(res, name) {
  return res.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
}

export function csrfFromHtml(html) {
  return /name="_csrf" value="([^"]*)"/.exec(html)?.[1] ?? null;
}

export function countAttr(html, name) {
  return (html.match(new RegExp(`(?<![\\w-])${name}(?=[\\s=>/])`, 'g')) ?? []).length;
}

export function navCount(html, key) {
  return new RegExp(`data-nav-count="${key}"[^>]*>(\\d+)</span>`).exec(html)?.[1] ?? null;
}

export function olderHref(html) {
  const href = /<a href="([^"]+)"[^>]*>\s*Older results\s*<\/a>/.exec(html)?.[1];
  return href === undefined ? null : decodeEntities(href);
}

export function summaryValue(html, term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`<dt[^>]*>${escaped}</dt>\\s*<dd[^>]*>([^<]*)<`).exec(html)?.[1].trim() ?? null;
}

export function inviteTokenFrom(html) {
  return /\/invite\/([A-Za-z0-9_-]+)/.exec(html)?.[1] ?? null;
}

const EJS_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&#34;', "'": '&#39;' };

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => EJS_ENTITIES[c]);
}

export function decodeEntities(html) {
  return html
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&#34;', '"')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

export async function startApp(overrides = {}) {
  const stub = await startStubOpenAI();
  const { context } = buildContext({ env: overrides, stubUrl: stub.url });
  await syncEnvAdmin(context);
  const app = createApp(context);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${server.address().port}`;

  function request(path, { method, form, body, cookie, csrf, headers = {} } = {}) {
    const init = { method: method ?? (form ? 'POST' : 'GET'), redirect: 'manual', headers: { ...headers } };
    if (cookie) init.headers.cookie = cookie;
    if (body !== undefined) {
      if (form || csrf)
        throw new Error('request(): pass the CSRF token inside `body` or a header, not with `form`/`csrf`');
      init.body = body;
      init.method = method ?? 'POST';
    } else if (form || csrf) {
      const body = new URLSearchParams(form ?? {});
      if (csrf) body.set('_csrf', csrf);
      init.headers['content-type'] = 'application/x-www-form-urlencoded';
      init.body = body.toString();
      init.method = method ?? 'POST';
    }
    return fetch(`${url}${path}`, init);
  }

  async function anonymous(path = PATHS.login) {
    const res = await request(path);
    const html = await res.text();
    const pre = cookiesFrom(res).pre;
    return { cookie: pre ? `pre=${pre}` : undefined, csrf: csrfFromHtml(html), html, res };
  }

  async function postAnonymous(path, form, { pagePath = path } = {}) {
    const { cookie, csrf } = await anonymous(pagePath);
    return request(path, { form, cookie, csrf });
  }

  async function login(email, password = TEST_PASSWORD) {
    const res = await postAnonymous(PATHS.login, { email, password });
    const sid = cookiesFrom(res).sid;
    if (res.status !== 303 || !sid) throw new Error(`sign-in failed for ${email} (status ${res.status})`);
    const session = context.sessions.byToken(sid);
    return { cookie: `sid=${sid}`, csrf: session.csrf_token, res };
  }

  async function signedIn(options) {
    const user = await insertUser(context, options);
    return { user, ...(await login(user.email)) };
  }

  async function get(session, path) {
    const res = await request(path, { cookie: session.cookie });
    return { res, html: await res.text() };
  }

  async function post(session, path, form = {}, { csrf = session.csrf } = {}) {
    const res = await request(path, { form, cookie: session.cookie, csrf });
    return { res, html: await res.text() };
  }

  async function upload(
    session,
    path,
    {
      file,
      sampleType = 'urine',
      type = 'image/jpeg',
      name = 'photo.jpg',
      csrf = session.csrf,
      json = path === UPLOAD_PATHS.front,
      headers = {},
    } = {},
  ) {
    const body = new FormData();
    const init = { method: 'POST', body, redirect: 'manual', headers: { ...headers } };
    if (session.cookie) init.headers.cookie = session.cookie;
    if (json) init.headers.accept = 'application/json';
    if (csrf && path === UPLOAD_PATHS.front) init.headers['x-csrf-token'] = csrf;
    else if (csrf) body.set('_csrf', csrf);
    if (sampleType !== null) body.set('sample_type', sampleType);
    if (file) body.set('image', new Blob([file], { type }), name);
    const res = await fetch(`${url}${path}`, init);
    const html = await res.text();
    const isJson = (res.headers.get('content-type') ?? '').includes('application/json');
    return { res, html, json: isJson ? JSON.parse(html) : null };
  }

  async function close() {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await context.queueService.idle();
    await stub.close();
    context.db.close();
  }

  return {
    url,
    context,
    stub,
    express: app,
    close,
    request,
    anonymous,
    postAnonymous,
    login,
    createUser: (options) => insertUser(context, options),
    signedIn,
    get,
    post,
    upload,
  };
}

export async function withApp(env, fn) {
  const app = await startApp(env);
  try {
    return await fn(app);
  } finally {
    await app.close();
  }
}
