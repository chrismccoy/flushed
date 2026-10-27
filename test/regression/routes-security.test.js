import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { withApp, setCookieLine } from '../helpers/http.js';
import { insertAnalysis } from '../helpers/fixtures.js';
import { TEST_PASSWORD } from '../helpers/constants.js';
import { testConfig } from '../helpers/context.js';
import { UPLOAD_PATHS } from '../../routes/upload-paths.js';
import { InvalidCredentialsError } from '../../lib/errors.js';
import * as links from '../../routes/links.js';
import { securityHeaders } from '../../routes/security-headers.js';
import { pct } from '../../routes/format.js';

const NEW_PASSWORD = 'a brand new password';

function postUnfinishedUpload(baseUrl, path, cookie, waitMs = 1500) {
  return new Promise((resolve, reject) => {
    const boundary = 'regression-boundary';
    const req = http.request(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        cookie,
        accept: 'application/json',
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'content-length': String(5 * 1024 * 1024),
      },
    });
    const timer = setTimeout(() => {
      req.destroy();
      resolve(null);
    }, waitMs);
    req.on('response', (res) => {
      clearTimeout(timer);
      res.resume();
      req.destroy();
      resolve(res.statusCode);
    });
    req.on('error', (error) => {
      if (error.code !== 'ECONNRESET') reject(error);
    });
    req.write(
      `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="p.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`,
    );
    req.write(Buffer.alloc(64 * 1024));
  });
}

function getWithHost(baseUrl, path, cookie, host) {
  return new Promise((resolve, reject) => {
    const req = http.get(`${baseUrl}${path}`, { headers: { cookie, host } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve(body));
    });
    req.on('error', reject);
  });
}

test('#1 share links on pages ignore a forged Host header', { timeout: 30_000 }, async () => {
  await withApp({ HOST: '127.0.0.1', PORT: '4567' }, async (app) => {
    const s = await app.signedIn();
    const id = insertAnalysis(app, s.user.id);
    assert.equal((await app.post(s, `/dashboard/history/${id}/share`)).res.status, 303);
    const html = await getWithHost(app.url, `/dashboard/history/${id}`, s.cookie, 'evil.example');
    const links = html.match(/https?:\/\/[^"'\s<]+\/s\/[A-Za-z0-9_-]{32}/g) ?? [];
    assert.ok(links.length > 0, 'share link shown');
    for (const link of links) assert.ok(link.startsWith('http://127.0.0.1:4567/s/'), link);
  });
});

test('#1 the link origin comes from PUBLIC_URL or the configured HOST and PORT', () => {
  const { linkOrigin, shareUrl } = links;
  assert.equal(linkOrigin(testConfig({ HOST: '127.0.0.1', PORT: '3000' })), 'http://127.0.0.1:3000');
  assert.equal(linkOrigin(testConfig({ HOST: '::1', PORT: '8080' })), 'http://[::1]:8080');
  assert.equal(linkOrigin(testConfig({ PUBLIC_URL: 'https://flushed.example/' })), 'https://flushed.example');
  const req = { protocol: 'http', get: () => 'evil.example' };
  assert.throws(() => shareUrl(null, req, 'tok'), /link origin/);
});

test('#2 a rate-limited user is refused before the upload body is read', { timeout: 30_000 }, async () => {
  await withApp({ RATE_LIMIT_ANALYZE_MAX: '1' }, async (app) => {
    const s = await app.signedIn({ credits: 10 });
    app.context.analyzeLimiter.check(`analyze:${s.user.id}`);
    assert.equal(await postUnfinishedUpload(app.url, UPLOAD_PATHS.front, s.cookie), 429);
    assert.equal(await postUnfinishedUpload(app.url, UPLOAD_PATHS.queue, s.cookie), 429);
  });
});

test('#2 uploads under the limit still need a valid CSRF token', { timeout: 30_000 }, async () => {
  await withApp({}, async (app) => {
    const s = await app.signedIn({ credits: 10 });
    const front = await app.upload(s, UPLOAD_PATHS.front, { file: Buffer.from('x'), csrf: 'wrong' });
    assert.equal(front.res.status, 403);
    const queue = await app.upload(s, UPLOAD_PATHS.queue, { file: Buffer.from('x'), csrf: 'wrong' });
    assert.equal(queue.res.status, 403);
  });
});

test('#3 one IP cannot spray sign-in attempts across many emails', { timeout: 30_000 }, async () => {
  await withApp({ RATE_LIMIT_PUBLIC_FORM_MAX: '2' }, async (app) => {
    const { cookie, csrf } = await app.anonymous('/login');
    for (let i = 0; i < 10; i++) {
      const form = { email: `spray${i}@example.com`, password: 'whatever whatever' };
      const res = await app.request('/login', { form, cookie, csrf });
      assert.equal(res.status, 400, `attempt ${i + 1}`);
    }
    const res = await app.request('/login', { form: { email: 'spray10@example.com', password: 'x' }, cookie, csrf });
    assert.equal(res.status, 429);
    assert.match(await res.text(), /Too many attempts\. Try again in a few minutes\./);
  });
});

test('#3 the ip+email bucket still refuses after publicFormMax attempts', { timeout: 30_000 }, async () => {
  await withApp({ RATE_LIMIT_PUBLIC_FORM_MAX: '2' }, async (app) => {
    const { cookie, csrf } = await app.anonymous('/login');
    const form = { email: 'same@example.com', password: 'whatever whatever' };
    assert.equal((await app.request('/login', { form, cookie, csrf })).status, 400);
    assert.equal((await app.request('/login', { form, cookie, csrf })).status, 400);
    assert.equal((await app.request('/login', { form, cookie, csrf })).status, 429);
  });
});

test('#6 HSTS follows req.secure, not the Secure cookie setting', () => {
  const run = (config, req) => {
    const headers = {};
    const res = { setHeader: (name, value) => (headers[name] = value) };
    let called = false;
    securityHeaders(config)(req, res, () => (called = true));
    assert.ok(called);
    return headers['Strict-Transport-Security'];
  };
  const secureCookies = testConfig({ TRUST_PROXY: '1' });
  assert.equal(secureCookies.session.cookieSecure, true);
  assert.equal(run(secureCookies, { secure: false }), undefined);
  assert.match(run(testConfig(), { secure: true }), /^max-age=31536000; includeSubDomains$/);
});

test('#6 HSTS is sent only for proxied HTTPS requests when trust proxy is on', { timeout: 30_000 }, async () => {
  await withApp({ TRUST_PROXY: '1' }, async (app) => {
    const plain = await app.request('/login', { headers: { 'x-forwarded-proto': 'http' } });
    assert.equal(plain.headers.get('strict-transport-security'), null);
    const tls = await app.request('/login', { headers: { 'x-forwarded-proto': 'https' } });
    assert.match(tls.headers.get('strict-transport-security') ?? '', /max-age=31536000/);
  });
});

test(
  '#22 a failed sign-in after a password change redirects to /login instead of a 500',
  {
    timeout: 30_000,
  },
  async () => {
    await withApp({}, async (app) => {
      const s = await app.signedIn();
      app.context.authService.signIn = async () => {
        throw new InvalidCredentialsError('disabled concurrently');
      };
      const { res } = await app.post(s, '/account/password', { current: TEST_PASSWORD, next: NEW_PASSWORD });
      assert.equal(res.status, 303);
      assert.equal(res.headers.get('location'), '/login?reset=1');
      assert.match(setCookieLine(res, 'sid') ?? '', /^sid=;/);
    });
  },
);

test('#43 pct shows a dash for values that are not finite numbers', () => {
  assert.equal(pct(Number.NaN), '—');
  assert.equal(pct(Number.POSITIVE_INFINITY), '—');
  assert.equal(pct('abc'), '—');
  assert.equal(pct(null), '—');
  assert.equal(pct(0.123), '12.3%');
  assert.equal(pct(0), '0.0%');
});
