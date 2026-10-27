import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../config/root.js';

test('README documents privacy and the disclaimer and links to SETUP.md, which documents setup and nginx', () => {
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const needle of [
    'store:false',
    'zero-retention',
    'This is general information, not a diagnosis.',
    '(SETUP.md)',
  ]) {
    assert.ok(readme.includes(needle), `README is missing: ${needle}`);
  }
  const setup = fs.readFileSync(new URL('../SETUP.md', import.meta.url), 'utf8');
  for (const needle of [
    'npm install',
    'cp .env.example .env',
    'SESSION_SECRET',
    'SETTINGS_ENC_KEY',
    "node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"",
    'ADMIN_EMAIL',
    'ADMIN_PASSWORD',
    'npm run dev',
    'proxy_pass',
    'TRUST_PROXY=1',
    'proxy_read_timeout 180s',
    'client_max_body_size 12m',
    'OPENAI_BASE_URL',
    '/v1',
    'First real run',
  ]) {
    assert.ok(setup.includes(needle), `SETUP.md is missing: ${needle}`);
  }
  for (const [name, text] of [
    ['README', readme],
    ['SETUP.md', setup],
  ]) {
    assert.ok(!text.includes('create-admin'), `${name} must not mention the removed create-admin script`);
    assert.doesNotMatch(text, /sk-[A-Za-z0-9]{10,}/, `${name} must not contain a key`);
  }
});

test('SETUP.md names every source file of the main folders and every .env.example variable', () => {
  const setup = fs.readFileSync(path.join(PROJECT_ROOT, 'SETUP.md'), 'utf8');
  const folders = ['app', 'config', 'db', 'domain', 'lib', 'routes', 'services', 'public/js', 'scripts'];
  const missing = [];
  for (const folder of folders) {
    for (const entry of fs.readdirSync(path.join(PROJECT_ROOT, folder), { recursive: true })) {
      const name = path.basename(String(entry));
      if (/\.(m?js)$/.test(name) && !setup.includes(name)) missing.push(`${folder}/${entry}`);
    }
  }
  assert.deepEqual(missing, [], 'files missing from the SETUP.md project tree');
  const example = fs.readFileSync(path.join(PROJECT_ROOT, '.env.example'), 'utf8');
  const names = [...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]);
  assert.ok(names.length > 20, 'read the .env.example variables');
  assert.deepEqual(
    names.filter((name) => !setup.includes(`\`${name}\``)),
    [],
    '.env.example variables missing from SETUP.md',
  );
});
