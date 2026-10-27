import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, cookiesFrom, setCookieLine, csrfFromHtml } from '../helpers/http.js';
import { TEST_PASSWORD } from '../helpers/constants.js';

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

test('GET / while signed out redirects to /login with 303', async () => {
  const res = await app.request('/');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/login');
});

test('a deeper page while signed out keeps the path in next', async () => {
  const res = await app.request('/account');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/login?next=%2Faccount');
});

test('a signed-out POST redirects to plain /login, without a next it could not replay', async () => {
  const res = await app.postAnonymous('/account/password', { password: 'x' }, { pagePath: '/login' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/login');
});

test('correct credentials: 303 to / and an httpOnly, SameSite=Lax sid cookie', async () => {
  const user = await app.createUser({ email: 'right@example.com' });
  const res = await app.postAnonymous('/login', { email: 'RIGHT@example.com ', password: TEST_PASSWORD });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/');
  const line = setCookieLine(res, 'sid');
  assert.ok(line, 'sid cookie set');
  assert.match(line, /HttpOnly/i);
  assert.match(line, /SameSite=Lax/i);
  assert.match(line, /Path=\//);
  assert.doesNotMatch(line, /Secure/i, 'not Secure outside production');
  const sid = cookiesFrom(res).sid;
  assert.equal(app.context.sessions.byToken(sid).user_id, user.id);

  const home = await app.request('/', { cookie: `sid=${sid}` });
  assert.equal(home.status, 200);
});

test('login honours a safe next path and ignores an off-site one', async () => {
  await app.createUser({ email: 'next@example.com' });
  const ok = await app.postAnonymous(
    '/login?next=%2Faccount',
    { email: 'next@example.com', password: TEST_PASSWORD },
    { pagePath: '/login?next=%2Faccount' },
  );
  assert.equal(ok.headers.get('location'), '/account');
  const bad = await app.postAnonymous(
    '/login?next=%2F%2Fevil.example',
    { email: 'next@example.com', password: TEST_PASSWORD },
    { pagePath: '/login' },
  );
  assert.equal(bad.headers.get('location'), '/');
});

test('wrong credentials: 400 with the copy and no session cookie', async () => {
  await app.createUser({ email: 'wrong@example.com' });
  for (const form of [
    { email: 'wrong@example.com', password: 'not the password' },
    { email: 'nobody@example.com', password: TEST_PASSWORD },
  ]) {
    const res = await app.postAnonymous('/login', form);
    assert.equal(res.status, 400);
    assert.equal(setCookieLine(res, 'sid'), undefined);
    const html = await res.text();
    assert.match(html, /Incorrect email or password\./);
  }
});

test('a disabled account cannot sign in', async () => {
  const user = await app.createUser({ email: 'off@example.com' });
  app.context.users.setDisabled(user.id, true);
  const res = await app.postAnonymous('/login', { email: 'off@example.com', password: TEST_PASSWORD });
  assert.equal(res.status, 400);
  assert.equal(setCookieLine(res, 'sid'), undefined);
});

test('the 11th login attempt in a window is refused with 429 and the page copy', async () => {
  const { cookie, csrf } = await app.anonymous('/login');
  const form = { email: 'flood@example.com', password: 'whatever whatever' };
  for (let i = 0; i < 10; i++) {
    const res = await app.request('/login', { form, cookie, csrf });
    assert.equal(res.status, 400, `attempt ${i + 1}`);
  }
  const res = await app.request('/login', { form, cookie, csrf });
  assert.equal(res.status, 429);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /Too many attempts\. Try again in a few minutes\./);
});

test('POST /login without the anonymous CSRF token is refused with 403', async () => {
  await app.createUser({ email: 'nocsrf@example.com' });
  const { cookie } = await app.anonymous('/login');
  const missing = await app.request('/login', {
    form: { email: 'nocsrf@example.com', password: TEST_PASSWORD },
    cookie,
  });
  assert.equal(missing.status, 403);
  assert.equal(setCookieLine(missing, 'sid'), undefined);
  const { csrf } = await app.anonymous('/login');
  const noCookie = await app.request('/login', {
    form: { email: 'nocsrf@example.com', password: TEST_PASSWORD },
    csrf,
  });
  assert.equal(noCookie.status, 403);
});

test('logout is a CSRF-checked POST that ends the session', async () => {
  const user = await app.createUser();
  const { cookie, csrf } = await app.login(user.email);
  const refused = await app.request('/logout', { method: 'POST', cookie });
  assert.equal(refused.status, 403);

  const res = await app.request('/logout', { cookie, csrf });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/login');
  assert.match(setCookieLine(res, 'sid'), /Expires=Thu, 01 Jan 1970/);
  const after = await app.request('/', { cookie });
  assert.equal(after.status, 303);
});

test('POST /account/password without _csrf is 403 and changes nothing', async () => {
  const user = await app.createUser();
  const { cookie } = await app.login(user.email);
  const res = await app.request('/account/password', {
    form: { current: TEST_PASSWORD, next: 'a brand new password' },
    cookie,
  });
  assert.equal(res.status, 403);
  await app.login(user.email); 
});

test('POST /account/password changes the password, ends other sessions, keeps this browser signed in', async () => {
  const user = await app.createUser();
  const other = await app.login(user.email);
  const mine = await app.login(user.email);

  const page = await app.request('/account', { cookie: mine.cookie });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /name="current"/);

  const res = await app.request('/account/password', {
    form: { current: TEST_PASSWORD, next: 'a brand new password' },
    cookie: mine.cookie,
    csrf: mine.csrf,
  });
  assert.equal(res.status, 303, 'POST/redirect/GET: a refresh does not re-post the form');
  assert.equal(res.headers.get('location'), '/account?notice=changed');
  const fresh = cookiesFrom(res).sid;
  assert.ok(fresh, 'a fresh session cookie is issued');
  assert.notEqual(`sid=${fresh}`, mine.cookie);

  assert.equal((await app.request('/account', { cookie: other.cookie })).status, 303);
  assert.equal((await app.request('/account', { cookie: mine.cookie })).status, 303);
  const after = await app.request('/account?notice=changed', { cookie: `sid=${fresh}` });
  assert.equal(after.status, 200);
  assert.match(await after.text(), /Password changed\./);
  await app.login(user.email, 'a brand new password');
});

test('POST /account/password with a wrong current or short new password shows the reason', async () => {
  const user = await app.createUser();
  const { cookie, csrf } = await app.login(user.email);
  const wrong = await app.request('/account/password', {
    form: { current: 'nope nope nope', next: 'a brand new password' },
    cookie,
    csrf,
  });
  assert.equal(wrong.status, 400);
  assert.match(await wrong.text(), /Your current password is incorrect\./);
  const short = await app.request('/account/password', {
    form: { current: TEST_PASSWORD, next: 'short' },
    cookie,
    csrf,
  });
  assert.equal(short.status, 400);
  assert.match(await short.text(), /Password must be at least 10 characters\./);
  await app.login(user.email); 
});

test('a signed-in non-admin gets 404 for /admin, the same page as any unknown path', async () => {
  const user = await app.createUser();
  const { cookie } = await app.login(user.email);
  const admin = await app.request('/admin', { cookie });
  assert.equal(admin.status, 404);
  const sub = await app.request('/admin/users', { cookie });
  assert.equal(sub.status, 404);
  const unknown = await app.request('/no-such-page', { cookie });
  assert.equal(unknown.status, 404);
  assert.match(await admin.text(), /Page not found/);
});

test('/admin while signed out redirects to sign in', async () => {
  const res = await app.request('/admin');
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location'), /^\/login/);
});

test('the sidebar shows admin links to admins only', async () => {
  const user = await app.createUser();
  const admin = await app.createUser({ role: 'admin' });
  const userPage = await (await app.request('/account', { cookie: (await app.login(user.email)).cookie })).text();
  const adminPage = await (await app.request('/account', { cookie: (await app.login(admin.email)).cookie })).text();
  assert.doesNotMatch(userPage, /href="\/admin\/settings"/);
  assert.match(adminPage, /href="\/admin\/settings"/);
  assert.match(userPage, /href="\/dashboard\/history"/);
  assert.match(userPage, /Flushed/);
});

test('/invite/<bad> shows 200 with the invalid-link copy and no form', async () => {
  const res = await app.request('/invite/not-a-real-token');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /This invite link is not valid\./);
  assert.doesNotMatch(html, /name="password"/);
});

test('a valid invite form post creates the account, signs in and redirects to /', async () => {
  const admin = await app.createUser({ role: 'admin' });
  const { token } = app.context.invitesService.create({ role: 'user', label: 'for Bob', createdBy: admin.id });

  const page = await app.request(`/invite/${token}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /name="display_name"/);
  assert.match(html, /name="email"/);
  assert.match(html, /name="password"/);

  const res = await app.postAnonymous(`/invite/${token}`, {
    display_name: 'Bob',
    email: 'bob@example.com',
    password: 'bobs long password',
  });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/');
  const sid = cookiesFrom(res).sid;
  const bob = app.context.users.byEmail('bob@example.com');
  assert.equal(bob.display_name, 'Bob');
  assert.equal(bob.role, 'user');
  assert.equal(app.context.credits.balance(bob.id), 0);
  assert.equal(app.context.sessions.byToken(sid).user_id, bob.id);

  const again = await app.request(`/invite/${token}`);
  assert.match(await again.text(), /This invite link has already been used\./);
});

test('an invite form post normalizes the email once for both redeem and sign-in', async (t) => {
  const admin = await app.createUser({ role: 'admin' });
  const { token } = app.context.invitesService.create({ role: 'user', createdBy: admin.id });
  const redeem = t.mock.method(app.context.invitesService, 'redeem');
  const signIn = t.mock.method(app.context.authService, 'signIn');

  const res = await app.postAnonymous(`/invite/${token}`, {
    display_name: 'Cleo',
    email: '  Cleo@Example.COM ',
    password: 'cleos long password',
  });
  assert.equal(res.status, 303);
  assert.equal(redeem.mock.calls[0].arguments[1].email, 'cleo@example.com');
  assert.equal(signIn.mock.calls[0].arguments[0], 'cleo@example.com');
});

test('an invite form post with a short password re-shows the form with the reason', async () => {
  const admin = await app.createUser({ role: 'admin' });
  const { token } = app.context.invitesService.create({ role: 'user', createdBy: admin.id });
  const res = await app.postAnonymous(`/invite/${token}`, {
    display_name: 'Cy',
    email: 'cy@example.com',
    password: 'short',
  });
  assert.equal(res.status, 400);
  const html = await res.text();
  assert.match(html, /Password must be at least 10 characters\./);
  assert.match(html, /value="cy@example.com"/);
  assert.equal(app.context.users.byEmail('cy@example.com'), null);
  assert.equal(app.context.invitesService.problemForToken(token), null, 'invite still usable');
});

test('/reset/<token> sets the password, ends sessions and sends the user to sign in', async () => {
  const admin = await app.createUser({ role: 'admin' });
  const user = await app.createUser();
  const old = await app.login(user.email);
  const { token } = app.context.resetService.issue(user.id, admin.id);

  const page = await app.request(`/reset/${token}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /name="password"/);

  const res = await app.postAnonymous(`/reset/${token}`, { password: 'the reset password' });
  assert.equal(res.status, 303);
  const location = res.headers.get('location');
  assert.match(location, /^\/login/);
  const notice = await app.request(location);
  assert.match(await notice.text(), /Password updated\. Sign in with your new password\./);

  assert.equal((await app.request('/account', { cookie: old.cookie })).status, 303);
  await app.login(user.email, 'the reset password');

  const used = await app.request(`/reset/${token}`);
  assert.equal(used.status, 200);
  assert.match(await used.text(), /This reset link has already been used\./);
});

test('/reset/<bad> shows the invalid-link copy', async () => {
  const res = await app.request('/reset/nope');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /This reset link is not valid\./);
  assert.doesNotMatch(html, /name="password"/);
});

test('GET /login when signed in goes to /', async () => {
  const user = await app.createUser();
  const { cookie } = await app.login(user.email);
  const res = await app.request('/login', { cookie });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/');
});

test('the login form carries the anonymous token', async () => {
  const { html, cookie } = await app.anonymous('/login');
  assert.ok(cookie);
  assert.ok(csrfFromHtml(html));
});
