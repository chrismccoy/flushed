import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, startApp, withApp } from '../helpers/http.js';
import { insertAnalysis } from '../helpers/fixtures.js';
import { UNAVAILABLE_MESSAGE } from '../../domain/share-links.js';
import { categoryLabel } from '../../domain/categories.js';
import { SETTING_KEYS } from '../../domain/settings.js';
import { getHealthTips } from '../../domain/health-tips.js';

let app;
before(async () => {
  app = await startApp({ RATE_LIMIT_PUBLIC_FORM_MAX: '100' });
});
after(() => app.close());

async function shared(target = app, overrides) {
  const owner = await target.createUser({ displayName: 'Olive Ownerson' });
  const analysisId = insertAnalysis(target, owner.id, overrides);
  const { token } = target.context.sharesService.share(owner.id, analysisId);
  return { owner, analysisId, token };
}

const stripCsrf = (html) => html.replace(/<meta name="csrf-token"[^>]*>/, '');

const SHARE_TITLE = 'A shared result on Flushed';

const SHARE_DESCRIPTION = 'Open the link to see the result.';

function assertGenericHead(html) {
  assert.ok(html.includes(`<title>${SHARE_TITLE}</title>`), 'title');
  assert.ok(html.includes(`<meta property="og:title" content="${SHARE_TITLE}"`), 'og:title');
  assert.ok(html.includes(`<meta name="description" content="${SHARE_DESCRIPTION}"`), 'description');
  assert.ok(html.includes(`<meta property="og:description" content="${SHARE_DESCRIPTION}"`), 'og:description');
  assert.doesNotMatch(html, /og:image/);
}

const VOLATILE_HEADERS = new Set([
  'date',
  'set-cookie',
  'etag',
  'content-length',
  'keep-alive',
  'connection',
  'ratelimit-remaining',
]);

function stableHeaders(res) {
  return Object.fromEntries([...res.headers].filter(([name]) => !VOLATILE_HEADERS.has(name)));
}

test('a live link renders the result for a signed-out visitor, with no owner data', async () => {
  const health_tips = getHealthTips('urine', 'pale_yellow');
  const { owner, token } = await shared(app, { health_tips });
  const res = await app.request(`/s/${token}`);
  const html = await res.text();
  assert.equal(res.status, 200);
  assertGenericHead(html);
  assert.match(html, /Shared result/);
  assert.match(html, /data-field="health_tips"/);
  assert.ok(html.includes(escapeHtml(health_tips.tips[0])));
  assert.match(html, /capitalize">urine<\/span> · analyzed \d{4}-\d{2}-\d{2}/);
  assert.match(html, /data-field="label"/);
  assert.match(html, /class="swatch /);
  assert.match(html, /data-field="disclaimer"/);
  assert.equal(owner.display_name, 'Olive Ownerson');
  assert.ok(!html.includes(owner.email), 'no owner email');
  assert.ok(!html.includes(owner.display_name), 'no owner display name');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('near-miss, revoked and unknown tokens all get the same 404 page', async () => {
  const { token } = await shared();
  const revoked = await shared();
  app.context.sharesService.revokeOwn(revoked.owner.id, revoked.analysisId);
  const tries = [`${token}x`, token.toUpperCase(), revoked.token, 'a'.repeat(32)];
  const bodies = [];
  for (const t of tries) {
    const res = await app.request(`/s/${t}`);
    const html = await res.text();
    assert.equal(res.status, 404, t);
    assert.ok(html.includes(escapeHtml(UNAVAILABLE_MESSAGE)), t);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    bodies.push(stripCsrf(html));
  }
  for (const b of bodies) assert.equal(b, bodies[0]);
  assert.equal((await app.request(`/s/${token}`)).status, 200, 'the real link still opens');
});

test('link-preview bots get a bare stub with no result content and are not counted', async () => {
  const { analysisId, token } = await shared();
  for (const ua of ['Slackbot-LinkExpanding 1.0', 'facebookexternalhit/1.1', 'Twitterbot/1.0']) {
    const res = await app.request(`/s/${token}`, { headers: { 'user-agent': ua } });
    const html = await res.text();
    assert.equal(res.status, 200, ua);
    assertGenericHead(html);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex', ua);
    assert.equal(res.headers.get('cache-control'), 'no-store', ua);
    assert.ok(!html.includes('data-result'), `${ua}: no result card`);
    assert.ok(!html.includes('data-field'), `${ua}: no result fields`);
    assert.ok(!html.includes(categoryLabel('pale_yellow')), `${ua}: no category label`);
    assert.ok(!html.includes('Pale.'), `${ua}: no colour text`);
    assert.doesNotMatch(html, /urine|pale/i, `${ua}: no sample type or colour`);
  }
  assert.equal(app.context.shares.liveForAnalysis(analysisId).view_count, 0);
});

test('a HEAD request answers 200 but is not counted', async () => {
  const { analysisId, token } = await shared();
  const head = await app.request(`/s/${token}`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('cache-control'), 'no-store');
  assert.equal(app.context.shares.liveForAnalysis(analysisId).view_count, 0, 'HEAD not counted');
  assert.equal((await app.request(`/s/${token}`)).status, 200);
  assert.equal(app.context.shares.liveForAnalysis(analysisId).view_count, 1, 'GET counted');
});

test('trashed, owner-disabled and switch-off links get the byte-identical unknown-token 404', async (t) => {
  t.after(() => app.context.settings.set(SETTING_KEYS.publicSharing, true, null));
  const unknown = await app.request(`/s/${'b'.repeat(32)}`);
  const expected = { status: unknown.status, headers: stableHeaders(unknown), body: stripCsrf(await unknown.text()) };
  assert.equal(expected.status, 404);

  const trashed = await shared();
  app.context.analyses.trashOwned(trashed.analysisId, trashed.owner.id);
  const disabled = await shared();
  app.context.users.setDisabled(disabled.owner.id, true);
  const switchedOff = await shared();

  const visit = async (token) => {
    const res = await app.request(`/s/${token}`);
    return { status: res.status, headers: stableHeaders(res), body: stripCsrf(await res.text()) };
  };
  assert.deepEqual(await visit(trashed.token), expected, 'trashed');
  assert.deepEqual(await visit(disabled.token), expected, 'owner disabled');
  app.context.settings.set(SETTING_KEYS.publicSharing, false, null);
  assert.deepEqual(await visit(switchedOff.token), expected, 'switch off');
  assertGenericHead(expected.body);
});

test('the share page is rate limited per IP, with a neutral 429 page', async () => {
  await withApp({ RATE_LIMIT_PUBLIC_FORM_MAX: '3' }, async (small) => {
    const { token } = await shared(small);
    for (let i = 0; i < 3; i++) assert.equal((await small.request(`/s/${token}`)).status, 200);
    const res = await small.request(`/s/${token}`);
    const html = await res.text();
    assert.equal(res.status, 429);
    assert.ok(res.headers.get('retry-after'));
    assertGenericHead(html);
    assert.ok(!html.includes('Back to sign in'), 'no sign-in link');
    assert.ok(!html.includes('href="/login"'), 'no link to sign in');
    assert.match(html, /href="\/"[^>]*>[\s\S]*?Go to Flushed/);
  });
});

test('RATE_LIMIT_SHARE_MAX limits the share page apart from the public forms', async () => {
  await withApp({ RATE_LIMIT_PUBLIC_FORM_MAX: '100', RATE_LIMIT_SHARE_MAX: '2' }, async (small) => {
    const { token } = await shared(small);
    for (let i = 0; i < 2; i++) assert.equal((await small.request(`/s/${token}`)).status, 200);
    assert.equal((await small.request(`/s/${token}`)).status, 429);
    assert.equal((await small.request('/login')).status, 200, 'the sign-in page has its own limit');
  });
});
