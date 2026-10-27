import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { humanize, APP_LOCALS } from '../../routes/app-locals.js';
import { plural } from '../../lib/plural.js';
import { MIN_PASSWORD_LENGTH } from '../../domain/limits.js';
import { inviteTokenFrom, startApp } from '../helpers/http.js';
import { SAMPLE_TYPES } from '../../domain/categories.js';
import { pct } from '../../routes/format.js';
import { isAdmin } from '../../domain/roles.js';

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

test('sampleDisplay gives every sample type its toggle icon', () => {
  for (const type of SAMPLE_TYPES) assert.match(APP_LOCALS.sampleDisplay[type].icon, /^fa-/, type);
  assert.deepEqual(APP_LOCALS.sampleDisplay.urine, { icon: 'fa-solid fa-droplet' });
  assert.deepEqual(APP_LOCALS.sampleDisplay.stool, { icon: 'fa-solid fa-circle' });
});

test('humanize and plural', () => {
  assert.equal(humanize('pale_yellow'), 'pale yellow');
  assert.equal(humanize(null), '');
  assert.equal(plural(1, 'credit'), '1 credit');
  assert.equal(plural(0, 'credit'), '0 credits');
  assert.equal(plural(3, 'saved version'), '3 saved versions');
  assert.equal('disclaimer' in APP_LOCALS, false);
});

test('the sample types, the percentage formatter and the admin check are app locals, not per-render', () => {
  assert.equal(APP_LOCALS.sampleTypes, SAMPLE_TYPES);
  assert.equal(APP_LOCALS.pct, pct);
  assert.equal(APP_LOCALS.isAdminUser, isAdmin);
});

test('backLink sends signed-in people to Analyze and everyone else to sign in', () => {
  assert.deepEqual(APP_LOCALS.backLink({ id: 1, role: 'user' }), { href: '/', label: 'Back to Analyze' });
  assert.deepEqual(APP_LOCALS.backLink(undefined), { href: '/login', label: 'Back to sign in' });
  assert.deepEqual(APP_LOCALS.backLink(null), { href: '/login', label: 'Back to sign in' });
});

test('invite and reset forms use the real password minimum', async () => {
  const s = await app.signedIn({ role: 'admin' });
  const created = await app.post(s, '/admin/invites', { role: 'user' });
  const token = inviteTokenFrom((await app.get(s, created.res.headers.get('location'))).html);
  const { html: page } = await app.anonymous(`/invite/${token}`);
  assert.match(page, new RegExp(`minlength="${MIN_PASSWORD_LENGTH}"`));
  assert.match(page, new RegExp(`At least ${MIN_PASSWORD_LENGTH} characters`));
});
