import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../helpers/http.js';
import { insertAnalysis } from '../helpers/fixtures.js';

let app;
let user;
before(async () => {
  app = await startApp();
  user = await app.signedIn({ credits: 5 });
});
after(() => app.close());

const count = (html, pattern) => (html.match(pattern) ?? []).length;

const scriptSrcs = (html) => [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);

function assertWholeDocument(html, label) {
  assert.equal(count(html, /<!doctype html>/gi), 1, `${label}: doctype`);
  for (const tag of ['html', 'body', 'main']) {
    assert.equal(count(html, new RegExp(`<${tag}[\\s>]`, 'g')), 1, `${label}: <${tag}>`);
    assert.equal(count(html, new RegExp(`</${tag}>`, 'g')), 1, `${label}: </${tag}>`);
  }
  assert.ok(html.trimEnd().endsWith('</html>'), `${label}: ends the document`);
}

test('shell and public pages are each one whole document', async () => {
  const id = insertAnalysis(app, user.user.id);
  for (const path of [
    '/dashboard',
    '/dashboard/analyze',
    '/dashboard/trash',
    `/dashboard/history/${id}`,
    '/account',
    '/',
    '/nope',
  ]) {
    const { html } = await app.get(user, path);
    assertWholeDocument(html, path);
  }
  for (const path of ['/login', '/invite/bogus', '/reset/bogus', '/s/bogus']) {
    const res = await app.request(path);
    assertWholeDocument(await res.text(), path);
  }
});

test('the shell loads the partial-owned scripts once, before the page module', async () => {
  const { html } = await app.get(user, '/dashboard/analyze');
  assert.deepEqual(scriptSrcs(html), ['/js/inline-confirm.js', '/js/copy-link.js', '/js/queue-upload.js']);
  assert.match(html, /<script type="module" src="\/js\/queue-upload\.js">/);
  const plain = await app.get(user, '/dashboard');
  assert.deepEqual(scriptSrcs(plain.html), ['/js/inline-confirm.js', '/js/copy-link.js']);
});

test('heading actions print inside the heading row, after the <h1>', async () => {
  const id = insertAnalysis(app, user.user.id);
  const { html } = await app.get(user, `/dashboard/history/${id}`);
  assert.match(
    html,
    /<div data-page-head[^>]*>\s*<h1[^>]*>Result<\/h1>\s*<form action="\/dashboard\/history\/\d+\/share"/,
  );
});

test('the public layout: centred pages sit in .pub-centre with no scripts; the front page loads its module', async () => {
  const login = await (await app.request('/login')).text();
  assert.match(login, /<main class="pub-main" data-public-main>\s*<div class="pub-centre">/);
  assert.doesNotMatch(login, /class="pub-foot"/, 'no brand footer');
  assert.deepEqual(scriptSrcs(login), []);
  const { html: front } = await app.get(user, '/');
  assert.doesNotMatch(front, /pub-centre/);
  assert.match(front, /class="pub-foot"/, 'the brand footer');
  assert.deepEqual(scriptSrcs(front), ['/js/upload.js']);
});
