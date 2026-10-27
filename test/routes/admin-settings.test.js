import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../helpers/http.js';
import { encrypt, parseKey } from '../../lib/secret-box.js';
import { OVERRIDE_SWITCHES } from '../../domain/settings.js';

const ENC_KEY = 'ab'.repeat(32);
const apps = [];
afterEach(async () => {
  while (apps.length) await apps.pop().close();
});

const SETTINGS = '/admin/settings';

async function setup(env = {}) {
  const app = await startApp(env);
  apps.push(app);
  return { app, admin: await app.signedIn({ role: 'admin' }) };
}

test('non-admin gets 404', async () => {
  const { app } = await setup();
  const s = await app.signedIn();
  assert.equal((await app.get(s, SETTINGS)).res.status, 404);
  assert.equal((await app.post(s, SETTINGS)).res.status, 404);
});

test('page renders no-store, models, status, never a key', async () => {
  const { app, admin } = await setup();
  const { res, html } = await app.get(admin, SETTINGS);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.ok(!html.includes('sk-'));
  assert.match(html, /<option value="gpt-6.2-astra"/);
  assert.match(html, /name="api_key"[^>]*type="password"|type="password"[^>]*name="api_key"/);
  assert.match(html, /autocomplete="off"/);
  for (const n of OVERRIDE_SWITCHES.map((sw) => sw.name)) {
    assert.ok(html.includes(`name="${n}"`), n);
  }
  assert.match(html, /shared_rules_v2/);
});

test('saving switches and model succeeds with 303 notice', async () => {
  const { app, admin } = await setup();
  const r = await app.post(admin, SETTINGS, {
    override_prompt_urine: 'on',
    override_model: 'on',
    openai_model: 'gpt-6.2-sol',
    api_key: '',
  });
  assert.equal(r.res.status, 303);
  assert.match(r.res.headers.get('location'), /^\/admin\/settings\?notice=saved$/);
  assert.equal(app.context.settings.get('override_prompt_urine'), true);
  assert.equal(app.context.settings.get('override_prompt_stool'), false);
  assert.equal(app.context.settings.get('openai_model'), 'gpt-6.2-sol');
  const page = await app.get(admin, '/admin/settings?notice=saved');
  assert.match(page.html, /Settings saved/);
  assert.match(page.html, /gpt-6\.2-sol/);
});

test('model outside the list is 400 and nothing is saved', async () => {
  const { app, admin } = await setup();
  const r = await app.post(admin, SETTINGS, { override_prompt_urine: 'on', openai_model: 'gpt-evil' });
  assert.equal(r.res.status, 400);
  assert.equal(r.res.headers.get('cache-control'), 'no-store');
  assert.match(r.html, /Choose a model from the list\./);
  assert.equal(app.context.settings.get('override_prompt_urine'), undefined);
});

test('a saved retired model is preselected as its successor and shown with the rename warning', async () => {
  const { app, admin } = await setup();
  app.context.settings.set('override_model', true);
  app.context.settings.set('openai_model', 'gpt-6-astra');
  const { html } = await app.get(admin, SETTINGS);
  assert.match(html, /<option value="gpt-6\.2-astra"[^>]*selected/);
  assert.doesNotMatch(html, /<option value="gpt-6-astra"/);
  assert.match(html, /Saved model gpt-6-astra was renamed to gpt-6\.2-astra; save Settings to update it\./);
});

test('saving a key without an enc key fails, nothing stored', async () => {
  const { app, admin } = await setup();
  const r = await app.post(admin, SETTINGS, {
    override_prompt_urine: 'on',
    openai_model: 'gpt-6-luna',
    api_key: 'sk-secret-9999',
  });
  assert.equal(r.res.status, 400);
  assert.ok(r.html.includes('Set SETTINGS_ENC_KEY in .env before saving an API key.'));
  assert.ok(!r.html.includes('sk-secret'));
  assert.equal(r.res.headers.get('cache-control'), 'no-store');
  assert.equal(app.context.settings.get('openai_api_key_enc'), undefined);
  assert.equal(app.context.settings.get('override_prompt_urine'), undefined);
});

test('saving a key encrypts it; page shows only masked hint; blank keeps it', async () => {
  const { app, admin } = await setup({ SETTINGS_ENC_KEY: ENC_KEY });
  let r = await app.post(admin, SETTINGS, {
    override_api_key: 'on',
    openai_model: 'gpt-6-luna',
    api_key: 'sk-secret-ABCD',
  });
  assert.equal(r.res.status, 303);
  const stored = app.context.settings.get('openai_api_key_enc');
  assert.match(stored, /^enc:v1:/);
  assert.ok(!stored.includes('sk-secret'));
  const page = await app.get(admin, SETTINGS);
  assert.ok(!page.html.includes('sk-'));
  assert.ok(page.html.includes('••••ABCD'));
  assert.equal(page.res.headers.get('cache-control'), 'no-store');

  r = await app.post(admin, SETTINGS, { override_api_key: 'on', openai_model: 'gpt-6-luna', api_key: '' });
  assert.equal(r.res.status, 303);
  assert.equal(app.context.settings.get('openai_api_key_enc'), stored);

  r = await app.post(admin, SETTINGS, { openai_model: 'gpt-6-luna', api_key: '', remove_api_key: 'on' });
  assert.equal(r.res.status, 303);
  assert.equal(app.context.settings.get('openai_api_key_enc'), '');
  assert.ok(!(await app.get(admin, SETTINGS)).html.includes('••••'));
});

test('blank key with no enc key still saves other settings', async () => {
  const { app, admin } = await setup();
  const r = await app.post(admin, SETTINGS, { override_prompt_stool: 'on', openai_model: 'gpt-6-luna', api_key: '' });
  assert.equal(r.res.status, 303);
  assert.equal(app.context.settings.get('override_prompt_stool'), true);
});

test('undecryptable stored key shows the warning', async () => {
  const { app, admin } = await setup({ SETTINGS_ENC_KEY: ENC_KEY });
  app.context.settings.set('override_api_key', true);
  app.context.settings.set('openai_api_key_enc', encrypt('sk-old-WXYZ', parseKey('cd'.repeat(32))));
  const { html } = await app.get(admin, SETTINGS);
  assert.ok(html.includes('Stored API key could not be decrypted; using .env key.'));
  assert.ok(!html.includes('sk-'));
});

function sharingChecked(html) {
  const input = html.match(/<input[^>]*name="public_sharing"[^>]*>/s);
  assert.ok(input, 'public_sharing switch rendered');
  return /\schecked\b/.test(input[0]);
}

test('public share links switch is checked by default, unchecked after saving it off', async () => {
  const { app, admin } = await setup();
  const first = await app.get(admin, SETTINGS);
  assert.ok(first.html.includes('Public share links'));
  assert.ok(first.html.includes('Turn off to make every share link stop working.'));
  assert.equal(sharingChecked(first.html), true);

  let r = await app.post(admin, SETTINGS, { override_model: 'on', openai_model: 'gpt-6-luna' });
  assert.equal(r.res.status, 303);
  assert.equal(app.context.settings.get('public_sharing'), false);
  assert.equal(app.context.settings.get('override_model'), true);
  assert.equal(app.context.settings.get('override_prompt_urine'), false);
  assert.equal(sharingChecked((await app.get(admin, SETTINGS)).html), false);

  r = await app.post(admin, SETTINGS, { public_sharing: 'on', openai_model: 'gpt-6-luna' });
  assert.equal(r.res.status, 303);
  assert.equal(app.context.settings.get('public_sharing'), true);
  assert.equal(app.context.settings.get('override_model'), false);
  assert.equal(sharingChecked((await app.get(admin, SETTINGS)).html), true);
});
