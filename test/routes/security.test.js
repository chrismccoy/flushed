import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';
import { startApp, withApp, cookiesFrom, setCookieLine } from '../helpers/http.js';
import { TEST_PASSWORD } from '../helpers/constants.js';
import { requireUser, requireAdmin } from '../../routes/guards.js';
import { MULTIPART_PATHS } from '../../routes/csrf.js';
import { UPLOAD_PATHS } from '../../routes/upload-paths.js';

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>/i;
const INLINE_HANDLER = /\son[a-z]+\s*=/i;
const INLINE_STYLE = /\sstyle\s*=/i;

function assertSafeHtml(res, html, label) {
  const csp = res.headers.get('content-security-policy') ?? '';
  assert.match(csp, /script-src 'self'/, `${label}: CSP`);
  assert.match(csp, /frame-ancestors 'none'/, `${label}: CSP frame-ancestors`);
  assert.doesNotMatch(csp, /unsafe-inline/, `${label}: no unsafe-inline`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff', `${label}: nosniff`);
  assert.equal(res.headers.get('x-frame-options'), 'DENY', `${label}: frame options`);
  assert.doesNotMatch(html, INLINE_SCRIPT, `${label}: inline <script>`);
  assert.doesNotMatch(html, INLINE_HANDLER, `${label}: inline event handler`);
  assert.doesNotMatch(html, INLINE_STYLE, `${label}: inline style attribute`);
}

test('every rendered page has the CSP and no inline script, handler or style', async () => {
  const user = await app.createUser();
  const admin = await app.createUser({ role: 'admin' });
  const { token: invite } = app.context.invitesService.create({ role: 'user', createdBy: admin.id });
  const { token: reset } = app.context.resetService.issue(user.id, admin.id);
  const signedIn = await app.login(user.email);
  const adminIn = await app.login(admin.email);

  const pages = [
    ['/login', undefined, 200],
    ['/login?reset=1', undefined, 200],
    [`/invite/${invite}`, undefined, 200],
    ['/invite/bad', undefined, 200],
    [`/reset/${reset}`, undefined, 200],
    ['/reset/bad', undefined, 200],
    ['/', signedIn.cookie, 200],
    ['/account', signedIn.cookie, 200],
    ['/account', adminIn.cookie, 200],
    ['/admin', signedIn.cookie, 404],
    ['/nowhere', signedIn.cookie, 404],
  ];
  for (const [path, cookie, status] of pages) {
    const res = await app.request(path, { cookie });
    assert.equal(res.status, status, path);
    assert.match(res.headers.get('content-type'), /text\/html/, path);
    assertSafeHtml(res, await res.text(), path);
  }

  const posts = [
    ['/login', { email: user.email, password: 'wrong wrong wrong' }],
    ['/invite/bad', { display_name: 'X', email: 'x@example.com', password: 'long enough pw' }],
  ];
  for (const [path, form] of posts) {
    const res = await app.postAnonymous(path, form, { pagePath: '/login' });
    assert.equal(res.status, 400, path);
    assertSafeHtml(res, await res.text(), `POST ${path}`);
  }
  const oneTime = [
    ['/admin/invites', { role: 'admin', label: 'one-time' }],
    [`/admin/users/${user.id}/reset-link`, {}],
  ];
  for (const [path, form] of oneTime) {
    const posted = await app.request(path, { form, cookie: adminIn.cookie, csrf: adminIn.csrf });
    assert.equal(posted.status, 303, `${path}: post/redirect/get`);
    const res = await app.request(posted.headers.get('location'), { cookie: adminIn.cookie });
    assert.equal(res.status, 200, path);
    const html = await res.text();
    assert.match(html, /data-one-time-link/, `${path}: shows the one-time link`);
    assertSafeHtml(res, html, `POST ${path}`);
  }

  const forbidden = await app.request('/account/password', { form: {}, cookie: signedIn.cookie });
  assert.equal(forbidden.status, 403);
  assertSafeHtml(forbidden, await forbidden.text(), '403 page');
});

test('the anonymous pre cookie is httpOnly, SameSite=Lax and lasts two hours', async () => {
  const res = await app.request('/login');
  const line = setCookieLine(res, 'pre');
  assert.ok(line);
  assert.match(line, /HttpOnly/i);
  assert.match(line, /SameSite=Lax/i);
  assert.match(line, /Max-Age=7200/);
});

test('a GET with a valid pre cookie reuses it instead of minting another', async () => {
  const { cookie } = await app.anonymous('/login');
  const again = await app.request('/login', { cookie });
  assert.equal(setCookieLine(again, 'pre'), undefined);
});

test('a tampered pre cookie is refused', async () => {
  await app.createUser({ email: 'tamper@example.com' });
  const { cookie, csrf } = await app.anonymous('/login');
  const [token, exp, sig] = cookie.slice('pre='.length).split('.');
  const forged = `pre=${token}.${Number(exp) + 999999}.${sig}`;
  const res = await app.request('/login', {
    form: { email: 'tamper@example.com', password: TEST_PASSWORD },
    cookie: forged,
    csrf,
  });
  assert.equal(res.status, 403);
  assert.equal(setCookieLine(res, 'sid'), undefined);
});

test("an anonymous token from one browser does not pass with another browser's cookie", async () => {
  await app.createUser({ email: 'swap@example.com' });
  const a = await app.anonymous('/login');
  const b = await app.anonymous('/login');
  const res = await app.request('/login', {
    form: { email: 'swap@example.com', password: TEST_PASSWORD },
    cookie: a.cookie,
    csrf: b.csrf,
  });
  assert.equal(res.status, 403);
});

test('the session CSRF token is accepted from the x-csrf-token header', async () => {
  const user = await app.createUser();
  const { cookie, csrf } = await app.login(user.email);
  const res = await app.request('/logout', { method: 'POST', cookie, headers: { 'x-csrf-token': csrf } });
  assert.equal(res.status, 303);
});

test("a session token does not work as another session's token", async () => {
  const a = await app.createUser();
  const b = await app.createUser();
  const sa = await app.login(a.email);
  const sb = await app.login(b.email);
  const res = await app.request('/logout', { cookie: sa.cookie, csrf: sb.csrf });
  assert.equal(res.status, 403);
});

test('a body over 64kb is refused with 413', async () => {
  const { cookie, csrf } = await app.anonymous('/login');
  const res = await app.request('/login', { form: { email: 'x'.repeat(70 * 1024), password: 'x' }, cookie, csrf });
  assert.equal(res.status, 413);
});

test('a malformed body gets plain 400 copy, never parser internals', async () => {
  const user = await app.createUser();
  const { cookie, csrf } = await app.login(user.email);
  const bad = await app.request('/account/password', {
    cookie,
    headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
    body: '{not json',
  });
  assert.equal(bad.status, 400);
  const html = await bad.text();
  assert.match(html, /That request could not be read\./);
  assert.doesNotMatch(html, /SyntaxError|JSON|at .*\.js:\d+/);
});

test('requireUser/requireAdmin: API flavour answers JSON 401 and 404', async () => {
  const mini = express();
  mini.use((req, _res, next) => {
    req.user = req.get('x-role') ? { id: 1, role: req.get('x-role') } : null;
    next();
  });
  mini.get('/u', requireUser({ api: true }), (_req, res) => res.json({ ok: true }));
  mini.get('/a', requireAdmin({ api: true }), (_req, res) => res.json({ ok: true }));
  const server = await new Promise((resolve) => {
    const s = mini.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/u`)).status, 401);
    assert.equal((await fetch(`${base}/u`, { headers: { 'x-role': 'user' } })).status, 200);
    assert.equal((await fetch(`${base}/a`)).status, 401);
    const denied = await fetch(`${base}/a`, { headers: { 'x-role': 'user' } });
    assert.equal(denied.status, 404);
    assert.deepEqual(await denied.json(), { error: 'Not found.' });
    assert.equal((await fetch(`${base}/a`, { headers: { 'x-role': 'admin' } })).status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('a malformed :id is the 404 page on every route that takes one', async () => {
  const user = await app.signedIn();
  const admin = await app.signedIn({ role: 'admin' });
  const userRoutes = {
    get: ['/dashboard/jobs/ID', '/dashboard/history/ID'],
    post: [
      '/dashboard/history/ID/share',
      '/dashboard/history/ID/unshare',
      '/dashboard/history/ID/delete',
      '/dashboard/trash/ID/restore',
      '/dashboard/trash/ID/purge',
    ],
  };
  const adminRoutes = {
    get: ['/admin/results/ID', '/admin/users/ID', '/admin/users/ID/delete', '/admin/shares/ID'],
    post: [
      '/admin/results/ID/review',
      '/admin/results/ID/delete',
      '/admin/users/ID/credits',
      '/admin/users/ID/reset-link',
      '/admin/users/ID/disable',
      '/admin/users/ID/enable',
      '/admin/users/ID/role',
      '/admin/users/ID/delete',
      '/admin/invites/ID/revoke',
      '/admin/shares/ID/revoke',
    ],
  };
  for (const [session, routes] of [
    [user, userRoutes],
    [admin, adminRoutes],
  ]) {
    for (const bad of ['abc', '0', '1.5', '007']) {
      for (const path of routes.get) {
        const { res, html } = await app.get(session, path.replace('ID', bad));
        assert.equal(res.status, 404, `GET ${path} ${bad}`);
        assert.match(html, /Page not found\./, `GET ${path} ${bad}`);
      }
      for (const path of routes.post) {
        const { res, html } = await app.post(session, path.replace('ID', bad), {});
        assert.equal(res.status, 404, `POST ${path} ${bad}`);
        assert.match(html, /Page not found\./, `POST ${path} ${bad}`);
      }
    }
  }
});

test('HSTS is only sent for requests that came over TLS', async () => {
  const res = await app.request('/login');
  assert.equal(res.headers.get('strict-transport-security'), null);
  await withApp({ TRUST_PROXY: '1' }, async (proxied) => {
    const plain = await proxied.request('/login');
    assert.equal(plain.headers.get('strict-transport-security'), null);
    assert.match(setCookieLine(plain, 'pre'), /Secure/);
    const r = await proxied.request('/login', { headers: { 'x-forwarded-proto': 'https' } });
    assert.match(r.headers.get('strict-transport-security'), /max-age=31536000/);
  });
});

test('TRUST_PROXY=0 sends no HSTS and no Secure cookies', async () => {
  await withApp({ TRUST_PROXY: '0' }, async (plain) => {
    assert.equal(plain.context.config.session.cookieSecure, false);
    const r = await plain.request('/login');
    assert.equal(r.headers.get('strict-transport-security'), null);
    assert.doesNotMatch(setCookieLine(r, 'pre'), /Secure/);
  });
});

test('a multipart POST to a non-upload route is CSRF-checked', async () => {
  const user = await app.createUser();
  const { cookie, csrf } = await app.login(user.email);

  const form = new FormData();
  form.set('x', '1');
  const logout = await app.request('/logout', { cookie, body: form });
  assert.equal(logout.status, 403);
  assert.equal((await app.request('/account', { cookie })).status, 200, 'session still valid');

  const junk = await app.request('/logout', {
    cookie,
    headers: { 'content-type': 'multipart/form-data; boundary=x' },
    body: 'junk',
  });
  assert.equal(junk.status, 403);

  const change = new FormData();
  change.set('current', TEST_PASSWORD);
  change.set('next', 'a brand new password');
  const pw = await app.request('/account/password', { cookie, body: change });
  assert.equal(pw.status, 403);
  await app.login(user.email);

  const withHeader = await app.request('/logout', { cookie, headers: { 'x-csrf-token': csrf }, body: form });
  assert.equal(withHeader.status, 303);
});

test('only multipart POSTs to the upload paths defer the CSRF check', async () => {
  assert.deepEqual([...MULTIPART_PATHS], [UPLOAD_PATHS.front, UPLOAD_PATHS.queue]);
  const user = await app.createUser();
  const { cookie, csrf } = await app.login(user.email);
  const form = new FormData();
  form.set('x', '1');
  const deferred = await app.request(UPLOAD_PATHS.front, { cookie, body: form });
  assert.equal(deferred.status, 403);
  const accepted = await app.request(UPLOAD_PATHS.front, {
    cookie,
    headers: { 'x-csrf-token': csrf, accept: 'application/json' },
    body: form,
  });
  assert.equal(accepted.status, 400);
  const urlencoded = await app.request(UPLOAD_PATHS.front, { form: { x: '1' }, cookie });
  assert.equal(urlencoded.status, 403);
});

test('the session cookie is Secure behind a proxy', async () => {
  await withApp({ TRUST_PROXY: '1' }, async (proxied) => {
    await proxied.createUser({ email: 'p@example.com' });
    const res = await proxied.postAnonymous('/login', { email: 'p@example.com', password: TEST_PASSWORD });
    assert.equal(res.status, 303);
    assert.match(setCookieLine(res, 'sid'), /Secure/);
    assert.ok(cookiesFrom(res).sid);
  });
});

const GALLERY_INDEX = new URL('../../public/screenshots/index.html', import.meta.url);

test(
  'the screenshot gallery is public at /screenshots/ and kept out of search engines',
  {
    skip: fs.existsSync(GALLERY_INDEX)
      ? false
      : 'public/screenshots/index.html is missing (generated by npm run screenshots)',
  },
  async () => {
    const page = await app.request('/screenshots/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
    const html = await page.text();
    assert.match(html, /<title>Flushed — Screenshots<\/title>/);
    assert.doesNotMatch(html, /<script>(?!<\/script>)/, 'no inline script');

    const manifest = new URL('../../public/screenshots/desktop/manifest.json', import.meta.url);
    const firstShot = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')).shots[0]?.file : null;
    const shots = firstShot ? [`/screenshots/desktop/${firstShot}`] : [];
    for (const asset of ['/screenshots/gallery.js', '/screenshots/gallery.css', ...shots]) {
      const res = await app.request(asset);
      assert.equal(res.status, 200, asset);
    }

    const bare = await app.request('/screenshots');
    assert.equal(bare.status, 301);
    assert.equal(bare.headers.get('location'), '/screenshots/');

    assert.notEqual((await app.request('/js/')).status, 200);
  },
);

test('the CSRF multipart exemption covers exactly the routes that take uploads', async () => {
  assert.deepEqual([...MULTIPART_PATHS].sort(), Object.values(UPLOAD_PATHS).sort());
  const s = await app.signedIn({ credits: 1 });
  for (const path of MULTIPART_PATHS) {
    const { res } = await app.upload(s, path);
    assert.equal(res.status, 400, `${path} is exempted but no router posts there`);
  }
});
