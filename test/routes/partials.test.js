import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ejs from 'ejs';
import { PROJECT_ROOT } from '../../config/root.js';
import { APP_LOCALS } from '../../routes/app-locals.js';
import { toResultView } from '../../domain/result-view.js';
import { getHealthTips } from '../../domain/health-tips.js';
import { escapeHtml } from '../helpers/http.js';
import { analysisRow } from '../helpers/fixtures.js';

const render = (name, locals) =>
  ejs.renderFile(path.join(PROJECT_ROOT, 'views', 'partials', `${name}.ejs`), { ...APP_LOCALS, ...locals });

const ids = (html) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

test('sample-select: idPrefix prefixes the select id and its label', async () => {
  const plain = await render('sample-select', { sampleType: 'urine' });
  assert.deepEqual(ids(plain), ['sample_type']);
  assert.match(plain, /for="sample_type"/);
  const prefixed = await render('sample-select', { sampleType: 'urine', idPrefix: 'filter-' });
  assert.deepEqual(ids(prefixed), ['filter-sample_type']);
  assert.match(prefixed, /for="filter-sample_type"/);
});

test('role-select: idPrefix prefixes the select id', async () => {
  assert.deepEqual(ids(await render('admin/role-select', { selected: 'user' })), ['role']);
  assert.deepEqual(ids(await render('admin/role-select', { selected: 'user', idPrefix: 'invite-' })), ['invite-role']);
});

test('photo-picker: idPrefix prefixes every id and the drop zone label', async () => {
  const locals = { sampleTypes: APP_LOCALS.sampleTypes, maxMb: 8, maxBytes: 8 * 1024 * 1024 };
  const plain = await render('photo-picker', locals);
  const fixed = ['drop-zone', 'image-input', 'preview-wrap', 'preview', 'file-name', 'upload-error'];
  assert.deepEqual(ids(plain), fixed);
  assert.match(plain, /for="image-input"/);
  const prefixed = await render('photo-picker', { ...locals, idPrefix: 'queue-' });
  assert.deepEqual(
    ids(prefixed),
    fixed.map((id) => `queue-${id}`),
  );
  assert.match(prefixed, /for="queue-image-input"/);
});

async function renderResult(classification, withTips = true) {
  const tips = withTips ? getHealthTips('urine', classification) : null;
  const row = { id: 1, ...analysisRow(1, { classification, health_tips: tips }) };
  const html = await render('result', { result: toResultView(row) });
  return { html, tips };
}

test('result: health tips render tips, seek care, pill and sources in order', async () => {
  const { html, tips } = await renderResult('pink_red');
  for (const tip of tips.tips) assert.ok(html.includes(escapeHtml(tip)), tip);
  assert.ok(html.includes(escapeHtml(tips.when_to_seek_care)));
  assert.match(html, /Prompt medical attention may be needed/);
  assert.match(html, /urgency-pill-urgent/);
  assert.match(html, /class="notice notice-error mb-0" data-field="seek_care"/);
  const links = [...html.matchAll(/<a [^>]*>/g)].map((m) => m[0]);
  assert.equal(links.length, tips.sources.length);
  for (const a of links) {
    assert.match(a, /target="_blank"/);
    assert.match(a, /rel="noopener noreferrer"/);
  }
  assert.equal(html.match(/<span class="sr-only"> \(opens in new tab\)<\/span>/g)?.length, tips.sources.length);
  const at = (field) => html.indexOf(`data-field="${field}"`);
  assert.ok(at('explanations_panel') >= 0);
  assert.ok(at('explanations_panel') < at('health_tip_items'));
  assert.ok(at('health_tip_items') < at('seek_care'));
  assert.ok(at('seek_care') < at('health_sources'));
});

test('result: routine and soon use their own pill text and colors', async () => {
  const routine = (await renderResult('dark_yellow')).html;
  assert.match(routine, /General guidance/);
  assert.match(routine, /urgency-pill-routine/);
  assert.match(routine, /class="notice notice-ok mb-0" data-field="seek_care"/);
  const soon = (await renderResult('orange')).html;
  assert.match(soon, /Follow up if persistent/);
  assert.match(soon, /urgency-pill-soon/);
  assert.match(soon, /class="notice notice-warn mb-0" data-field="seek_care"/);
});

test('result: inconclusive shows a neutral panel and no pill', async () => {
  const { html } = await renderResult('inconclusive');
  assert.match(html, /data-field="health_tips"/);
  assert.match(html, /class="notice notice-neutral mb-0" data-field="seek_care"/);
  assert.doesNotMatch(html, /data-field="urgency"/);
});

test('result: no health tips section when the row has none', async () => {
  const { html } = await renderResult('pale_yellow', false);
  assert.doesNotMatch(html, /data-field="health_tips"/);
  assert.match(html, /data-field="explanations_panel"/);
});

test('pill: each tone gets its class, neutral the plain grey pill', async () => {
  assert.equal(
    (await render('pill', { text: 'Live', tone: 'green' })).trim(),
    '<span class="pill pill-green">Live</span>',
  );
  assert.equal(
    (await render('pill', { text: 'used', tone: 'amber' })).trim(),
    '<span class="pill pill-amber">used</span>',
  );
  assert.equal(
    (await render('pill', { text: 'Disabled', tone: 'red' })).trim(),
    '<span class="pill pill-red">Disabled</span>',
  );
  assert.equal((await render('pill', { text: 'Latest', tone: 'neutral' })).trim(), '<span class="pill">Latest</span>');
  assert.match(await render('pill', { text: '<b>', tone: 'green' }), /&lt;b&gt;/, 'the text is escaped');
});

test('post-button: one POST form with the CSRF field and its button; options add the icon, class and confirm hook', async () => {
  const plain = await render('post-button', {
    csrfToken: 'tok',
    post: { action: '/x/1/enable', label: 'Enable account', btn: 'btn-quiet btn-sm' },
  });
  assert.match(plain, /^<form action="\/x\/1\/enable" method="post">/);
  assert.match(plain, /<input type="hidden" name="_csrf" value="tok" \/>/);
  assert.match(plain, /<button type="submit" class="btn btn-quiet btn-sm">Enable account<\/button>/);
  assert.doesNotMatch(plain, /<i |data-confirm-hide|class="inline"/);
  const full = await render('post-button', {
    csrfToken: 'tok',
    icon: 'fa-solid fa-fire',
    post: {
      action: '/y',
      label: 'Restore',
      btn: 'btn-quiet btn-sm',
      icon: 'fa-solid fa-rotate-left',
      formClass: 'ml-2 inline',
      confirmHide: true,
    },
  });
  assert.match(full, /^<form action="\/y" method="post" class="ml-2 inline" data-confirm-hide>/);
  assert.match(full, /<i class="fa-solid fa-rotate-left" aria-hidden="true"><\/i>/);
  assert.doesNotMatch(full, /fa-fire/);
});

test('data-card: a table with the header and one row per item, or the empty state', async () => {
  const card = { rows: [{ when: 'd1', ip: '1.2.3.4', userAgent: 'UA' }], columns: ['Time', 'IP', 'User-agent'] };
  const table = await render('data-card', {
    card: { ...card, row: 'rows/share-view', empty: { icon: 'x', text: 'None.' } },
  });
  assert.match(table, /^<div class="card">/);
  assert.match(table, /<thead><tr><th>Time<\/th><th>IP<\/th><th>User-agent<\/th><\/tr><\/thead>/);
  assert.match(table, /<tr><td>d1<\/td><td>1\.2\.3\.4<\/td><td class="break-all">UA<\/td><\/tr>/);
  assert.doesNotMatch(table, /data-empty-state/);

  const empty = await render('data-card', {
    link: { kind: 'reset', url: 'u', expires: 'e' },
    card: {
      heading: 'Ledger',
      widget: 'ledger',
      extra: 'mt-6',
      rows: [],
      columns: ['Date'],
      row: 'rows/ledger',
      empty: { icon: 'fa-solid fa-coins', text: 'No credit activity yet.' },
    },
  });
  assert.match(empty, /^<section class="card mt-6" data-widget="ledger">/);
  assert.match(empty, /<div class="card-head"><h2>Ledger<\/h2><\/div>/);
  assert.match(empty, /No credit activity yet\./);
  assert.doesNotMatch(empty, /<table|<a /);
});

test('admin/link: renders the one-time link when given, nothing for null', async () => {
  const html = await render('admin/link', {
    link: { kind: 'invite', url: 'https://x.test/invite/t', expires: 'soon' },
  });
  assert.match(html, /Copy this invite link now\. It is shown only once and expires soon\./);
  assert.match(html, /value="https:\/\/x\.test\/invite\/t"/);
  assert.equal((await render('admin/link', { link: null })).trim(), '');
});

test('the admin user page sections render from their explicit locals alone', async () => {
  const target = { id: 4, display_name: 'Bob', email: 'bob@example.com', role: 'user', disabled: 0 };
  const profile = await render('admin/user-profile', {
    csrfToken: 'tok',
    target,
    accountStatus: { text: 'Active', tone: 'green' },
    joined: 'today',
    targetBalance: 7,
    canResetLink: true,
    canEnable: false,
    canDisable: true,
    canDelete: true,
    canChangeRole: true,
    ownAccountNote: false,
  });
  assert.match(profile, /<dd data-balance>7<\/dd>/);
  assert.match(profile, /<span class="pill pill-green">Active<\/span>/);
  assert.match(profile, /action="\/admin\/users\/4\/disable"/);
  const credits = await render('admin/user-credits', {
    csrfToken: 'tok',
    target,
    form: { action: 'remove', amount: '3', note: 'n' },
    maxAmount: 100,
    maxNote: 50,
  });
  assert.match(credits, /action="\/admin\/users\/4\/credits"/);
  assert.match(credits, /<option value="remove" selected>/);
  const ledger = await render('admin/user-ledger', {
    ledger: [{ when: 'd', delta: '+2', reason: 'grant', actor: 'A', note: '' }],
  });
  assert.match(ledger, /<tr><td>d<\/td><td>\+2<\/td><td>grant<\/td><td>A<\/td><td><\/td><\/tr>/);
});

test('the block editor fields render from their explicit locals alone', async () => {
  const prompt = await render('admin/prompt-fields', { label: 'Urine prompt', fixedCopy: 'Fixed.', body: 'text' });
  assert.match(prompt, /<h2>Urine prompt<\/h2>/);
  assert.match(prompt, /<textarea id="body"[^>]*>\ntext<\/textarea>/);
  const explanations = await render('admin/explanation-fields', {
    explanations: [{ type: 'urine', categories: [{ name: 'urine__pale_yellow', category: 'Pale yellow' }] }],
    fields: { urine__pale_yellow: 'Hydrated.', general_note: 'Note.' },
    disclaimer: 'Not a diagnosis.',
  });
  assert.match(explanations, /<textarea id="urine__pale_yellow"[^>]*>\nHydrated\.<\/textarea>/);
  assert.match(explanations, /data-disclaimer>Not a diagnosis\.</);
});

test('user-delete: the refusal shows only its own error, never an inherited page notice', async () => {
  const html = await ejs.renderFile(path.join(PROJECT_ROOT, 'views', 'pages', 'admin', 'user-delete.ejs'), {
    ...APP_LOCALS,
    csrfToken: 'tok',
    target: { id: 2, display_name: 'Me', email: 'me@example.com' },
    isSelf: true,
    managedByEnv: false,
    ownAccountMessage: 'You cannot delete your own account.',
    envAdminMessage: 'env',
    notice: 'A stray notice.',
    noticeLink: { href: '/x', label: 'stray' },
  });
  assert.match(html, /You cannot delete your own account\./);
  assert.doesNotMatch(html, /A stray notice|stray/);
});

test('reference-chart: idPrefix prefixes the heading id and the section label that points at it', async () => {
  const chart = {
    items: [{ category: 'amber', label: 'Amber', swatchClass: 'swatch-other', selected: true }],
    selectedLabel: 'Amber',
    status: 'Amber',
  };
  const plain = await render('reference-chart', { chart });
  assert.deepEqual(ids(plain), ['chart-title']);
  assert.match(plain, /aria-labelledby="chart-title"/);
  const prefixed = await render('reference-chart', { chart, idPrefix: 'second-' });
  assert.deepEqual(ids(prefixed), ['second-chart-title']);
  assert.match(prefixed, /aria-labelledby="second-chart-title"/);
});
