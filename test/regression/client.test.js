import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ejs from 'ejs';
import { PROJECT_ROOT } from '../../config/root.js';
import { APP_LOCALS } from '../../routes/app-locals.js';
import { toResultView } from '../../domain/result-view.js';
import { UPLOAD_PATHS } from '../../routes/upload-paths.js';
import { startApp } from '../helpers/http.js';
import { analysisRow, validResult } from '../helpers/fixtures.js';
import { makeJpeg } from '../helpers/images.js';

const XSS = '<img src=x onerror=alert(1)>';
const ESCAPED = '&lt;img src=x onerror=alert(1)&gt;';

let app;
before(async () => {
  app = await startApp();
});
after(() => app.close());

test('#8 POST /analyze escapes model text in the result HTML that upload.js injects', async () => {
  app.stub.respondWith(() =>
    JSON.stringify(validResult('urine', { color_description: `Pale ${XSS}`, limiting_factors: [`Blur ${XSS}`] })),
  );
  try {
    const s = await app.signedIn({ credits: 1 });
    const { res, json } = await app.upload(s, UPLOAD_PATHS.front, { file: await makeJpeg() });
    assert.equal(res.status, 200);
    assert.equal(json.result.color_description, `Pale ${XSS}`, 'the stub reply reached the result');
    assert.doesNotMatch(json.html, /<img/);
    assert.ok(json.html.includes(`Pale ${ESCAPED}`), 'color_description is escaped');
    assert.ok(json.html.includes(`<li>Blur ${ESCAPED}</li>`), 'limiting_factors are escaped');
  } finally {
    app.stub.reset();
  }
});

test('#8 partials/result escapes every model and snapshot text field, including the included partials', async () => {
  const row = {
    id: 1,
    ...analysisRow(1, {
      color_description: XSS,
      limiting_factors: [XSS],
      possible_explanations: { items: [XSS], general_note: XSS },
      health_tips: {
        urgency: 'routine',
        title: XSS,
        tips: [XSS],
        when_to_seek_care: XSS,
        sources: [{ label: XSS, url: 'https://example.com/"><img src=x onerror=alert(1)>' }],
      },
    }),
  };
  const html = await ejs.renderFile(path.join(PROJECT_ROOT, 'views', 'partials', 'result.ejs'), {
    ...APP_LOCALS,
    result: toResultView(row),
  });
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /"><img/);
  assert.ok(html.split(ESCAPED).length - 1 >= 8, 'each field shows the markup as escaped text');
});
