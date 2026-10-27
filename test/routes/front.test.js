import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { countAttr, decodeEntities, startApp, withApp } from '../helpers/http.js';
import { ANALYSIS_FAILED_MESSAGE, NO_CREDITS_MESSAGE } from '../../lib/errors.js';
import { UPLOAD_PATHS } from '../../routes/upload-paths.js';
import { PATHS } from '../../config/paths.js';
import { analysisRow, validResult } from '../helpers/fixtures.js';
import { GIF_BYTES, makeJpeg, makePng } from '../helpers/images.js';
import { SWATCHES, swatchClass, swatchRules } from '../../domain/swatches.js';
import { FIXED_DISCLAIMER } from '../../domain/explanations.js';
import tailwindConfig from '../../tailwind.config.js';
import { BRAND_PALETTE } from '../../config/brand.js';
import { ANALYZING_LABEL, IMAGE_TYPES, IMAGE_TYPES_TEXT, NO_PHOTO_HINT } from '../../domain/upload-copy.js';

const ANALYZE = UPLOAD_PATHS.front;

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

test('a user with one credit gets a result and the balance drops to 0, then is refused with 402', async () => {
  const s = await app.signedIn({ credits: 1 });
  const jpeg = await makeJpeg();
  const first = await app.upload(s, ANALYZE, { file: jpeg });
  assert.equal(first.res.status, 200);
  const { result } = first.json;
  assert.equal(result.classification, 'pale_yellow');
  assert.equal(result.label, 'Pale yellow');
  assert.equal(result.sample_type, 'urine');
  assert.equal(result.explanations.disclaimer, FIXED_DISCLAIMER);
  assert.ok(Array.isArray(result.explanations.items));
  assert.match(result.refs.shared, /^code:shared_rules_v2$/);
  assert.equal(first.json.balance, 0);
  assert.equal(first.json.balanceLabel, '0 credits');
  assert.equal(first.json.noCredits, true);
  assert.equal(app.context.credits.balance(s.user.id), 0);
  assert.equal(result.swatch_class, 'swatch-urine-pale_yellow');
  assert.equal(result.chart.items.length, 10);
  assert.equal(result.chart.selectedLabel, 'Pale yellow');
  assert.equal(result.chart.status, 'Selected: Pale yellow');
  assert.deepEqual(
    result.chart.items.filter((i) => i.selected).map((i) => i.category),
    ['pale_yellow'],
  );
  assert.equal(result.chart.items[0].swatchClass, 'swatch-urine-nearly_colorless');
  assert.ok(result.id && result.created_at && result.model_name);

  const html = first.json.html;
  assert.equal(typeof html, 'string');
  assert.match(html, /data-result/);
  assert.match(html, /data-field="label">Pale yellow<\/h3>/);
  assert.match(html, /class="swatch swatch-urine-pale_yellow"/);
  assert.equal(countAttr(html, 'data-chart-tile'), 10);
  assert.match(html, /data-category="pale_yellow" data-selected="true" aria-label="Pale yellow, predicted category"/);
  assert.match(html, /data-field="chart_status">Selected: Pale yellow</);
  assert.ok(decodeEntities(html).includes(FIXED_DISCLAIMER));
  assert.doesNotMatch(html, /<script|style=/);

  const second = await app.upload(s, ANALYZE, { file: jpeg });
  assert.equal(second.res.status, 402);
  assert.equal(second.json.error, NO_CREDITS_MESSAGE);
});

test('a 0-credit user sees a disabled analyze button and the message on GET /', async () => {
  const s = await app.signedIn({ credits: 0 });
  const { res, html } = await app.get(s, '/');
  assert.equal(res.status, 200);
  assert.match(html, /<button[^>]*id="analyze-button"[^>]*\bdisabled\b/);
  assert.ok(html.includes(NO_CREDITS_MESSAGE));
  assert.match(html, /<meta name="csrf-token" content="[^"]+"/);
  assert.match(html, /<script type="module" src="\/js\/upload\.js">/);
  assert.match(html, /id="result-slot"/);
  assert.doesNotMatch(html, /\sstyle\s*=/i);
});

test('a user with credits gets an enabled form; an admin sees the no-credits line', async () => {
  const s = await app.signedIn({ credits: 2 });
  const { html } = await app.get(s, '/');
  assert.doesNotMatch(html, /<button[^>]*id="analyze-button"[^>]*\bdisabled\b/);
  assert.match(html, /accept="image\/jpeg,image\/png,image\/webp"/);
  assert.ok(html.includes(`data-accept-types="${IMAGE_TYPES.join(',')}"`), 'the picker carries the accepted types');
  assert.ok(html.includes(`data-no-photo-message="${NO_PHOTO_HINT}"`), 'the picker carries the no-photo copy');
  assert.ok(html.includes(`${IMAGE_TYPES_TEXT}, up to`), 'the help text names the accepted types');
  assert.ok(html.includes(`action="${UPLOAD_PATHS.front}"`), 'the form posts to the analyze path');
  assert.ok(html.includes(`data-sign-in-path="${PATHS.login}"`), 'the script links an expired session to sign-in');

  const a = await app.signedIn({ role: 'admin' });
  const { html: adminHtml } = await app.get(a, '/');
  assert.ok(!adminHtml.includes('no credits used'));
  assert.doesNotMatch(adminHtml, /data-balance-note/);
  assert.doesNotMatch(adminHtml, /<button[^>]*id="analyze-button"[^>]*\bdisabled\b/);
});

test('an admin analyzes without credits and gets a null balance', async () => {
  const a = await app.signedIn({ role: 'admin' });
  const { res, json } = await app.upload(a, ANALYZE, {
    file: await makePng(),
    type: 'image/png',
    name: 'p.png',
    sampleType: 'stool',
  });
  assert.equal(res.status, 200);
  assert.equal(json.balance, null);
  assert.equal(json.balanceLabel, null);
  assert.equal(json.noCredits, false);
  assert.equal(json.result.sample_type, 'stool');
  assert.equal(json.result.classification, 'brown');
  assert.equal(json.result.chart.items.length, 9);
  assert.equal(json.result.chart.selectedLabel, 'Brown');
});

test('a GIF is refused with 415 and no credit is spent', async () => {
  const s = await app.signedIn({ credits: 1 });
  const { res, json } = await app.upload(s, ANALYZE, { file: GIF_BYTES, type: 'image/gif', name: 'a.gif' });
  assert.equal(res.status, 415);
  assert.match(json.error, /JPEG, PNG or WebP/);
  assert.equal(app.context.credits.balance(s.user.id), 1);
});

test('JPEG magic bytes with garbage after them are refused with 415 and no credit is spent', async () => {
  const s = await app.signedIn({ credits: 1 });
  const corrupt = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from('not really an image '.repeat(20)),
  ]);
  const { res, json } = await app.upload(s, ANALYZE, { file: corrupt });
  assert.equal(res.status, 415);
  assert.equal(json.error, 'This image could not be read.');
  assert.equal(app.context.credits.balance(s.user.id), 1);
});

test('an 11 MB upload is refused with 413 and no credit is spent', async () => {
  const s = await app.signedIn({ credits: 1 });
  const big = Buffer.concat([await makeJpeg(), Buffer.alloc(11 * 1024 * 1024)]);
  const { res, json } = await app.upload(s, ANALYZE, { file: big });
  assert.equal(res.status, 413);
  assert.match(json.error, /10 MB/);
  assert.equal(app.context.credits.balance(s.user.id), 1);
});

test('a missing file is 400 and an unknown sample type is 400, with no credit spent', async () => {
  const s = await app.signedIn({ credits: 1 });
  const none = await app.upload(s, ANALYZE);
  assert.equal(none.res.status, 400);
  const blood = await app.upload(s, ANALYZE, { file: await makeJpeg(), sampleType: 'blood' });
  assert.equal(blood.res.status, 400);
  const missing = await app.upload(s, ANALYZE, { file: await makeJpeg(), sampleType: null });
  assert.equal(missing.res.status, 400);
  assert.equal(app.context.credits.balance(s.user.id), 1);
});

test('a provider 500 gives 502 with the generic copy and refunds the credit', async () => {
  app.stub.respondWith(() => ({
    status: 500,
    json: { error: { message: 'boom secret', type: 'server_error' } },
  }));
  try {
    const s = await app.signedIn({ credits: 1 });
    const { res, json } = await app.upload(s, ANALYZE, { file: await makeJpeg(), name: 'a.jpg' });
    assert.equal(res.status, 502);
    assert.equal(json.error, ANALYSIS_FAILED_MESSAGE);
    assert.ok(!JSON.stringify(json).includes('secret'));
    assert.equal(app.context.credits.balance(s.user.id), 1);
  } finally {
    app.stub.reset();
  }
});

test('with no API key anywhere: 503 and the credit is refunded', async () => {
  await withApp({ OPENAI_API_KEY: '' }, async (bare) => {
    const s = await bare.signedIn({ credits: 1 });
    const { res, json } = await bare.upload(s, ANALYZE, { file: await makeJpeg(), name: 'a.jpg' });
    assert.equal(res.status, 503);
    assert.equal(json.error, 'Analysis is not set up yet. Ask the admin.');
    assert.equal(bare.context.credits.balance(s.user.id), 1);
  });
});

test('a missing or wrong CSRF token is 403 and no credit is spent', async () => {
  const s = await app.signedIn({ credits: 1 });
  const jpeg = await makeJpeg();
  const none = await app.upload(s, ANALYZE, { file: jpeg, csrf: null });
  assert.equal(none.res.status, 403);
  const wrong = await app.upload(s, ANALYZE, { file: jpeg, csrf: 'nope' });
  assert.equal(wrong.res.status, 403);
  assert.equal(app.context.credits.balance(s.user.id), 1);
});

test('the 21st analyze request in a window is 429 and spends no credit', async () => {
  const s = await app.signedIn({ credits: 25 });
  const jpeg = await makeJpeg();
  for (let i = 0; i < 20; i += 1) {
    const { res } = await app.upload(s, ANALYZE, { file: jpeg });
    assert.equal(res.status, 200, `request ${i + 1}`);
  }
  const { res, json } = await app.upload(s, ANALYZE, { file: jpeg });
  assert.equal(res.status, 429);
  assert.equal(json.error, 'Too many requests. Try again in a few minutes.');
  assert.equal(app.context.credits.balance(s.user.id), 5);
  const other = await app.signedIn({ credits: 1 });
  assert.equal((await app.upload(other, ANALYZE, { file: jpeg })).res.status, 200);
});

test('an anonymous POST /analyze is refused', async () => {
  const { res } = await app.upload({}, ANALYZE, { json: false });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location'), /^\/login/);
});

test('an expired session on the JSON POST /analyze gets 401 JSON, not a redirect', async () => {
  for (const session of [{}, { cookie: 'sid=expired-or-unknown-token', csrf: 'stale' }]) {
    const { res, json } = await app.upload(session, ANALYZE, { file: await makeJpeg() });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('location'), null);
    assert.deepEqual(json, { error: 'Sign in to continue.' });
  }
});

const TMP_VARS = process.platform === 'win32' ? ['TEMP', 'TMP'] : ['TMPDIR'];

async function withTmpDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-front-'));
  const previous = Object.fromEntries(TMP_VARS.map((name) => [name, process.env[name]]));
  for (const name of TMP_VARS) process.env[name] = dir;
  try {
    return await fn(dir);
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function assertNoBlobColumns(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  for (const { name } of tables) {
    for (const col of db.prepare(`PRAGMA table_info("${name}")`).all()) {
      assert.doesNotMatch(col.type, /blob/i, `${name}.${col.name}`);
    }
  }
}

test('uploads never reach disk: a fresh temp dir stays empty and no table has a BLOB column', async () => {
  await withTmpDir(async (dir) => {
    assert.equal(os.tmpdir(), dir);
    await withApp({}, async (local) => {
      const s = await local.signedIn({ credits: 3 });
      for (const [file, type] of [
        [await makeJpeg({ gps: true }), 'image/jpeg'],
        [await makePng(), 'image/png'],
      ]) {
        const { res } = await local.upload(s, ANALYZE, { file, type, name: 'x' });
        assert.equal(res.status, 200);
      }
      await local.upload(s, ANALYZE, { file: GIF_BYTES, type: '', name: 'x.gif' });
      assert.deepEqual(fs.readdirSync(dir), []);
      assertNoBlobColumns(local.context.db);
    });
  });
});

test('swatches: every category has a generated class with its colour, kept by the safelist', () => {
  const safelist = new Set(tailwindConfig.safelist);
  for (const [sample, map] of Object.entries(SWATCHES)) {
    for (const [category, hex] of Object.entries(map)) {
      const cls = swatchClass(sample, category);
      assert.equal(cls, `swatch-${sample}-${category}`);
      assert.deepEqual(swatchRules[`.${cls}`], { backgroundColor: hex }, cls);
      assert.ok(safelist.has(cls), `${cls} is safelisted`);
    }
  }
  assert.equal(swatchClass('urine', 'nonsense'), 'swatch-other');
  assert.ok(swatchRules['.swatch-other']);
});

test('GET / uses the public chrome, not the dashboard sidebar, and keeps the upload hooks', async () => {
  const s = await app.signedIn({ credits: 3, displayName: 'Pat <i>Q' });
  const { html } = await app.get(s, '/');
  assert.doesNotMatch(html, /data-sidebar/);
  assert.doesNotMatch(html, /<aside\b/);
  assert.doesNotMatch(html, /aria-label="Main"/);
  assert.match(html, /<header\b[^>]*\bdata-public-header\b/);
  assert.match(html, /<main\b[^>]*\bdata-public-main\b/);
  assert.match(html, /<meta name="csrf-token" content="[^"]+"/);
  assert.match(html, /data-balance-pill/);
  assert.match(html, /<[^>]*\bdata-balance-label\b[^>]*>3 credits</);
  assert.ok(html.includes('Pat &lt;i&gt;Q'));
  assert.ok(!html.includes('Pat <i>Q'));
  assert.match(html, /href="\/dashboard"/);
  assert.match(html, /<form action="\/logout" method="post">\s*<input type="hidden" name="_csrf" value="[^"]+"/);
  for (const hook of [
    'id="analyze-form"',
    `data-photo-picker data-max-bytes="${10 * 1024 * 1024}"`,
    'data-blocked="false"',
    `data-failed-message="${ANALYSIS_FAILED_MESSAGE}"`,
    `data-busy-label="${ANALYZING_LABEL}"`,
    'id="image-input"',
    'id="drop-zone"',
    'id="preview-wrap"',
    'id="upload-error"',
    'id="no-credits"',
    'id="result-slot"',
    'id="result-empty"',
    'data-sample-type="urine"',
  ]) {
    assert.ok(html.includes(hook), hook);
  }
  assert.doesNotMatch(html, /id="result-template"|data-field="chart"|data-chart-tile/);

  const a = await app.signedIn({ role: 'admin' });
  const { html: adminHtml } = await app.get(a, '/');
  assert.doesNotMatch(adminHtml, /data-balance-pill/);
  assert.match(adminHtml, /<span\b[^>]*\bdata-admin-pill\b[^>]*>[\s\S]*?Admin<\/span>/);
});

test('the analyze JSON hides the code-default general note but keeps the disclaimer', async () => {
  const s = await app.signedIn({ credits: 1 });
  const { res, json } = await app.upload(s, ANALYZE, { file: await makeJpeg() });
  assert.equal(res.status, 200);
  assert.equal(json.result.explanations.general_note, '');
  assert.equal(json.result.explanations.disclaimer, FIXED_DISCLAIMER);
});

test('a saved result hides the default note and shows an edited one, always with the disclaimer', async () => {
  const s = await app.signedIn({ credits: 0 });
  const base = analysisRow(s.user.id, { source: 'front', color_description: 'pale', model_name: 'm' });
  const { LEGACY_DEFAULT_NOTE } = await import('../../domain/result-view.js');
  const defaultId = app.context.analyses.insert({
    ...base,
    possible_explanations: { items: [], general_note: LEGACY_DEFAULT_NOTE },
  });
  const editedId = app.context.analyses.insert({
    ...base,
    possible_explanations: { items: [], general_note: 'Edited note <b>here</b>' },
  });
  const page = async (id) => (await app.get(s, `/dashboard/history/${id}`)).html;

  const def = decodeEntities(await page(defaultId));
  assert.match(def, /data-field="general_note" hidden><\/p>/);
  assert.ok(!def.includes(LEGACY_DEFAULT_NOTE));
  assert.ok(def.includes(FIXED_DISCLAIMER));

  const edited = await page(editedId);
  assert.match(edited, /data-field="general_note">Edited note &lt;b&gt;here&lt;\/b&gt;<\/p>/);
  assert.ok(decodeEntities(edited).includes(FIXED_DISCLAIMER));
  assert.equal(app.context.analyses.byId(defaultId).possible_explanations.general_note, LEGACY_DEFAULT_NOTE);
});

test('the favicon: /favicon.svg is served, /favicon.ico does not 404, and pages link the icon', async () => {
  const svg = await app.request('/favicon.svg');
  assert.equal(svg.status, 200);
  assert.match(svg.headers.get('content-type'), /image\/svg\+xml/);
  assert.ok((await svg.text()).includes(`fill="${BRAND_PALETTE[600]}"`), 'the favicon mirrors brand-600');
  const ico = await app.request('/favicon.ico');
  assert.equal(ico.status, 204);
  const login = (await app.anonymous('/login')).html;
  assert.match(login, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml" \/>/);
  const s = await app.signedIn({ credits: 1 });
  const dash = (await app.get(s, '/dashboard')).html;
  assert.match(dash, /<link rel="icon" href="\/favicon\.svg"/);
});

test('the server-rendered result escapes model text, so markup in it never becomes HTML', async () => {
  app.stub.respondWith(() =>
    JSON.stringify(
      validResult('urine', {
        color_description: '<img src=x onerror=alert(1)> "quoted"',
        limiting_factors: ['<script>alert(2)</script>'],
      }),
    ),
  );
  try {
    const s = await app.signedIn({ credits: 1 });
    const { res, json } = await app.upload(s, ANALYZE, { file: await makeJpeg(), name: 'a.jpg' });
    assert.equal(res.status, 200);
    assert.ok(json.html.includes('&lt;img src=x onerror=alert(1)&gt; &#34;quoted&#34;'));
    assert.ok(json.html.includes('&lt;script&gt;alert(2)&lt;/script&gt;'));
    assert.doesNotMatch(json.html, /<img|<script/);
    assert.doesNotMatch(json.html, /data-field="limits_wrap" hidden/, 'limits are shown');
  } finally {
    app.stub.reset();
  }
});

test('if the result card fails to render after the charge, the reply says the result was saved (no retry, no second charge)', async () => {
  const { user, ...s } = await app.signedIn({ credits: 2 });
  const broken = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-views-'));
  fs.mkdirSync(path.join(broken, 'partials'));
  fs.writeFileSync(path.join(broken, 'partials', 'result.ejs'), "<% throw new Error('render broke') %>");
  const views = app.express.get('views');
  app.express.set('views', [broken, views]);
  try {
    const { res, json } = await app.upload(s, ANALYZE, { file: await makeJpeg() });
    assert.equal(res.status, 200);
    assert.equal(json.html, null);
    assert.equal(json.balance, 1);
    assert.match(json.error, /result was saved/);
    assert.equal(app.context.analyses.forUser(user.id).length, 1);
    assert.equal(app.context.credits.balance(user.id), 1);
  } finally {
    app.express.set('views', views);
    fs.rmSync(broken, { recursive: true, force: true });
  }
});

test('if reading the new balance fails after the charge, the reply still says the result was saved', async () => {
  const { user, ...s } = await app.signedIn({ credits: 2 });
  const { creditsService } = app.context;
  const balance = creditsService.balance;
  creditsService.balance = () => {
    throw new Error('SQLITE_BUSY');
  };
  try {
    const { res, json } = await app.upload(s, ANALYZE, { file: await makeJpeg() });
    assert.equal(res.status, 200);
    assert.equal(json.html, null);
    assert.match(json.error, /result was saved/);
  } finally {
    creditsService.balance = balance;
  }
  assert.equal(app.context.analyses.forUser(user.id).length, 1);
  assert.equal(app.context.credits.balance(user.id), 1, 'charged once, never refunded');
});

test('if building the result view fails after the charge, the reply still says the result was saved', async () => {
  const { user, ...s } = await app.signedIn({ credits: 2 });
  const { analysisService } = app.context;
  const analyzeNow = analysisService.analyzeNow;
  analysisService.analyzeNow = async (args) =>
    Object.defineProperty({ ...(await analyzeNow(args)) }, 'possible_explanations', {
      get() {
        throw new Error('bad snapshot');
      },
    });
  try {
    const { res, json } = await app.upload(s, ANALYZE, { file: await makeJpeg() });
    assert.equal(res.status, 200);
    assert.equal(json.html, null);
    assert.match(json.error, /result was saved/);
  } finally {
    analysisService.analyzeNow = analyzeNow;
  }
  assert.equal(app.context.analyses.forUser(user.id).length, 1);
  assert.equal(app.context.credits.balance(user.id), 1, 'charged once, never refunded');
});
