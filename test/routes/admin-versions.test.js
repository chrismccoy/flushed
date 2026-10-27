import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { decodeEntities, escapeHtml, startApp, withApp } from '../helpers/http.js';
import { codeDefault } from '../../domain/blocks.js';
import { CATEGORIES } from '../../domain/categories.js';
import { FIXED_DISCLAIMER } from '../../domain/explanations.js';
import {
  toEditorModel,
  toHistoryRows,
  overviewHref,
  toDiffLines,
  versionLabel,
} from '../../routes/pages/admin/versions-view.js';
import { DELETED_USER } from '../../routes/format.js';

let app;
let admin;
before(async () => {
  app = await startApp();
  admin = await app.signedIn({ role: 'admin', displayName: 'Ada Admin' });
});
after(() => app.close());

const withFreshAdmin = (fn) =>
  withApp({}, async (fresh) => fn(fresh, await fresh.signedIn({ role: 'admin', displayName: 'Ada Admin' })));

test('non-admins get 404 on block routes', async () => {
  const s = await app.signedIn();
  for (const p of [
    '/admin/prompts',
    '/admin/explanations',
    '/admin/blocks/prompt_urine',
    '/admin/blocks/prompt_urine/edit',
    '/admin/blocks/prompt_urine/diff?a=0&b=0',
  ]) {
    assert.equal((await app.get(s, p)).res.status, 404, p);
  }
  assert.equal((await app.post(s, '/admin/blocks/prompt_urine', { body: 'x', message: 'm' })).res.status, 404);
});

test('overview pages show the active source', async () => {
  let r = await app.get(admin, '/admin/prompts');
  assert.equal(r.res.status, 200);
  assert.match(r.html, /urine_color_v2/);
  assert.match(r.html, /stool_color_v2/);
  assert.match(r.html, /shared_rules_v2/);
  r = await app.get(admin, '/admin/explanations');
  assert.equal(r.res.status, 200);
  assert.match(r.html, /explanations_v3/);
});

test('unknown block is 404', async () => {
  assert.equal((await app.get(admin, '/admin/blocks/nope')).res.status, 404);
  assert.equal((await app.get(admin, '/admin/blocks/nope/edit')).res.status, 404);
});

test('prompt editor shows the fixed-format copy', async () => {
  const { res, html } = await app.get(admin, '/admin/blocks/prompt_urine/edit');
  assert.equal(res.status, 200);
  assert.ok(
    html.includes(
      'Categories, fields and the output format are fixed in code; editing this text changes only the instructions.',
    ),
  );
});

test('edit urine -> history, diff; restore code default -> equals default', async () => {
  await withFreshAdmin(async (app, admin) => {
    const original = codeDefault('prompt_urine').body;
    let r = await app.post(admin, '/admin/blocks/prompt_urine', {
      body: `${original}\nExtra <b>line</b>`,
      message: 'add extra line',
    });
    assert.equal(r.res.status, 303);
    assert.match(r.res.headers.get('location'), /^\/admin\/blocks\/prompt_urine\?notice=saved$/);

    r = await app.get(admin, '/admin/blocks/prompt_urine?notice=saved');
    assert.match(r.html, /add extra line/);
    assert.match(r.html, /Ada Admin/);
    assert.match(r.html, /Changes saved/);

    r = await app.get(admin, '/admin/blocks/prompt_urine/diff?a=0&b=1');
    assert.equal(r.res.status, 200);
    assert.match(r.html, /Extra &lt;b&gt;line&lt;\/b&gt;/);
    assert.ok(!r.html.includes('Extra <b>line</b>'));
    assert.match(r.html, /diff-added/);

    r = await app.post(admin, '/admin/blocks/prompt_urine/restore/0');
    assert.equal(r.res.status, 303);
    const v2 = app.context.versionsService.get('prompt_urine', 2);
    assert.equal(v2.body, original);
    assert.equal(v2.message, 'Restore code default');
  });
});

test('prompt save errors re-render 400 with submitted text kept', async () => {
  await withFreshAdmin(async (app, admin) => {
    const r = await app.post(admin, '/admin/blocks/prompt_stool', { body: '   ', message: 'blank <i>try</i>' });
    assert.equal(r.res.status, 400);
    assert.match(r.html, /Prompt text can&#39;t be empty\./);
    assert.match(r.html, /blank &lt;i&gt;try&lt;\/i&gt;/);
    assert.equal(app.context.versionsService.latest('prompt_stool'), null);
    const r2 = await app.post(admin, '/admin/blocks/prompt_stool', { body: 'new stool text KEEPME', message: '' });
    assert.equal(r2.res.status, 400);
    assert.match(r2.html, /KEEPME/);
  });
});

test('version params are strict; bad ones are 404', async () => {
  for (const p of [
    '/admin/blocks/prompt_urine/diff?a=x&b=0',
    '/admin/blocks/prompt_urine/diff?a=0',
    '/admin/blocks/prompt_urine/diff?a=-1&b=0',
    '/admin/blocks/prompt_urine/diff?a=01&b=0',
    '/admin/blocks/prompt_urine/diff?a=0&b=99',
  ]) {
    assert.equal((await app.get(admin, p)).res.status, 404, p);
  }
  for (const v of ['abc', '1.5', '-1', '99', '01']) {
    assert.equal((await app.post(admin, `/admin/blocks/prompt_urine/restore/${v}`)).res.status, 404, v);
  }
});

function explanationsForm(overrides = {}) {
  const form = { general_note: 'A note', message: 'edit explanations' };
  for (const [type, cats] of Object.entries(CATEGORIES)) {
    for (const c of cats) form[`${type}__${c}`] = `First ${type} ${c}\n\n  Second item  \n`;
  }
  return { ...form, ...overrides };
}

test('explanations editor shows textareas and the read-only disclaimer', async () => {
  const { res, html } = await app.get(admin, '/admin/blocks/explanations/edit');
  assert.equal(res.status, 200);
  assert.match(html, /name="urine__pale_yellow"/);
  assert.match(html, /name="stool__red_or_reddish"/);
  assert.match(html, /name="general_note"/);
  assert.ok(html.includes(escapeHtml(FIXED_DISCLAIMER)));
});

test('explanations save builds canonical body; blank category -> 400, nothing saved', async () => {
  await withFreshAdmin(async (app, admin) => {
    let r = await app.post(admin, '/admin/blocks/explanations', explanationsForm({ urine__amber: ' \n \n' }));
    assert.equal(r.res.status, 400);
    assert.match(r.html, /urine\.amber/);
    assert.match(r.html, /First urine pale_yellow/);
    assert.equal(app.context.versionsService.latest('explanations'), null);

    r = await app.post(admin, '/admin/blocks/explanations', explanationsForm());
    assert.equal(r.res.status, 303);
    const saved = app.context.versionsService.latest('explanations');
    assert.deepEqual(saved.body.urine.amber, ['First urine amber', 'Second item']);
    assert.deepEqual(Object.keys(saved.body.urine), CATEGORIES.urine);
    assert.equal(saved.body.general_note, 'A note');
  });
});

test('history marks the Active row by what analyses use, not the latest', async () => {
  await withFreshAdmin(async (app, admin) => {
    const r0 = await app.post(admin, '/admin/blocks/prompt_shared', { body: 'Shared v1 text', message: 'first' });
    assert.equal(r0.res.status, 303);
    let { html } = await app.get(admin, '/admin/blocks/prompt_shared');
    assert.match(html, /<tr data-version="0" data-active="true"/);
    assert.match(html, /<tr data-version="1" data-active="false"/);
    app.context.settings.set('override_prompt_shared', true);
    ({ html } = await app.get(admin, '/admin/blocks/prompt_shared'));
    assert.match(html, /<tr data-version="1" data-active="true"/);
    assert.match(html, /<tr data-version="0" data-active="false"/);
  });
});

test('code default view is read-only, escaped, and linked', async () => {
  const def = codeDefault('prompt_urine').body;
  const line = def.split('\n').find((l) => /[<>&'"]/.test(l) || l.trim().length > 20);
  const r = await app.get(admin, '/admin/blocks/prompt_urine/default');
  assert.equal(r.res.status, 200);
  assert.ok(r.html.includes(escapeHtml(line)), 'default line present');
  assert.match((await app.get(admin, '/admin/blocks/prompt_urine')).html, /\/admin\/blocks\/prompt_urine\/default/);
  assert.match((await app.get(admin, '/admin/prompts')).html, /\/admin\/blocks\/prompt_urine\/default/);
  assert.equal((await app.get(admin, '/admin/blocks/nope/default')).res.status, 404);
  assert.equal((await app.get(admin, '/admin/blocks/explanations/default')).res.status, 200);
});

function textareaValue(html, id) {
  const match = new RegExp(`<textarea id="${id}"[^]*?>([^]*?)</textarea>`).exec(html);
  assert.ok(match, `textarea #${id} present`);
  return decodeEntities(match[1].replace(/^\r?\n/, ''));
}

test('the prompt editor round-trips a body that starts with a newline; saving it unchanged is refused', async () => {
  await withFreshAdmin(async (fresh, session) => {
    const original = codeDefault('prompt_shared').body;
    assert.ok(original.startsWith('\n'), 'precondition: the code default starts with a newline');
    const value = textareaValue((await fresh.get(session, '/admin/blocks/prompt_shared/edit')).html, 'body');
    assert.equal(value, original);

    const saved = await fresh.post(session, '/admin/blocks/prompt_shared', { body: value, message: 'unchanged' });
    assert.equal(saved.res.status, 400);
    assert.match(saved.html, /Nothing changed since the current version\./);
    assert.equal(fresh.context.versionsService.latest('prompt_shared'), null);
  });
});

test('toDiffLines turns diff parts into one marked line per text line, without the trailing newline', () => {
  const parts = [
    { value: 'same one\nsame two\n' },
    { value: 'gone\n', removed: true },
    { value: 'new\n', added: true },
    { value: 'tail' },
  ];
  assert.deepEqual(toDiffLines(parts), [
    { kind: 'same', text: 'same one', prefix: '  ' },
    { kind: 'same', text: 'same two', prefix: '  ' },
    { kind: 'removed', text: 'gone', prefix: '- ' },
    { kind: 'added', text: 'new', prefix: '+ ' },
    { kind: 'same', text: 'tail', prefix: '  ' },
  ]);
  assert.deepEqual(toDiffLines([]), []);
});

test('versionLabel names the code default and numbered versions', () => {
  assert.equal(versionLabel(0), 'Code default');
  assert.equal(versionLabel(0, { inSentence: true }), 'code default');
  assert.equal(versionLabel(3), 'v3');
  assert.equal(versionLabel(3, { inSentence: true }), 'v3');
});

test('overviewHref links prompt blocks to Prompts and the explanations block to Explanations', () => {
  assert.equal(overviewHref('prompt_urine'), '/admin/prompts');
  assert.equal(overviewHref('explanations'), '/admin/explanations');
});

test('toHistoryRows marks the newest row current and the active ref, and labels restores and authors', () => {
  const rows = toHistoryRows(
    [
      {
        version: 2,
        ref: 'db:2',
        message: 'back',
        author_name: null,
        created_at: '2026-01-02T00:00:00.000Z',
        restored_from: 0,
      },
      {
        version: 1,
        ref: 'db:1',
        message: 'm',
        author_name: 'Ada',
        created_at: '2026-01-01T00:00:00.000Z',
        restored_from: null,
      },
      { version: 0, ref: 'code:x', message: '', author_name: null, created_at: null, isCodeDefault: true },
    ],
    'db:1',
  );
  assert.deepEqual(
    rows.map((r) => [r.label, r.author, r.restoredFromLabel, r.current, r.active]),
    [
      ['v2', DELETED_USER, 'code default', true, false],
      ['v1', 'Ada', null, false, true],
      ['Code default', '', null, false, false],
    ],
  );
});

test('toEditorModel gives the explanations editor its fields and disclaimer; prompt blocks get nulls', () => {
  assert.deepEqual(toEditorModel('prompt_urine', null), { explanations: null, fields: null, disclaimer: null });
  const model = toEditorModel('explanations', { urine__yellow: 'a' });
  assert.deepEqual(model.fields, { urine__yellow: 'a' });
  assert.equal(model.disclaimer, FIXED_DISCLAIMER);
  assert.deepEqual(
    model.explanations.map((group) => group.type),
    ['urine', 'stool'],
  );
  assert.deepEqual(model.explanations[0].categories[0], {
    category: CATEGORIES.urine[0],
    name: `urine__${CATEGORIES.urine[0]}`,
  });
});
