import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { countAttr, inviteTokenFrom, startApp, summaryValue } from './helpers/http.js';
import { UPLOAD_PATHS } from '../routes/upload-paths.js';
import { makeJpeg } from './helpers/images.js';
import { ENV_ADMIN } from './helpers/fixtures.js';

const ADMIN_EMAIL = ENV_ADMIN.email;
const ADMIN_PASSWORD = ENV_ADMIN.password;

let app;
before(async () => {
  app = await startApp({ ADMIN_EMAIL, ADMIN_PASSWORD });
});
after(() => app.close());

test('invite, credits, both analysis paths, history, review and evaluation end to end', async () => {
  assert.equal(app.context.users.byEmail(ADMIN_EMAIL).role, 'admin');
  const admin = await app.login(ADMIN_EMAIL, ADMIN_PASSWORD);

  const created = await app.post(admin, '/admin/invites', { role: 'user', label: 'smoke' });
  assert.equal(created.res.status, 303);
  const shown = await app.get(admin, created.res.headers.get('location'));
  const token = inviteTokenFrom(shown.html);
  assert.ok(token, 'invite link is shown after the redirect');

  const redeemed = await app.postAnonymous(`/invite/${token}`, {
    display_name: 'Visitor',
    email: 'visitor@example.com',
    password: 'visitor long password',
  });
  assert.equal(redeemed.status, 303);
  const visitor = app.context.users.byEmail('visitor@example.com');
  assert.equal(app.context.credits.balance(visitor.id), 0);
  const user = await app.login('visitor@example.com', 'visitor long password');

  const grant = await app.post(admin, `/admin/users/${visitor.id}/credits`, {
    action: 'grant',
    amount: '2',
    note: 'smoke',
  });
  assert.equal(grant.res.status, 303);
  assert.equal(app.context.credits.balance(visitor.id), 2);

  const jpeg = await makeJpeg();
  const front = await app.upload(user, UPLOAD_PATHS.front, { file: jpeg });
  assert.equal(front.res.status, 200);
  assert.equal(front.json.result.classification, 'pale_yellow');

  const queued = await app.upload(user, UPLOAD_PATHS.queue, { file: jpeg });
  assert.equal(queued.res.status, 303);
  assert.match(queued.res.headers.get('location'), /^\/dashboard\/jobs\/\d+$/);
  await app.context.queueService.idle();

  const { res: history, html: historyHtml } = await app.get(user, '/dashboard/history');
  assert.equal(history.status, 200);
  assert.equal(countAttr(historyHtml, 'data-history-row'), 2);
  const analysisId = Number(/\/dashboard\/history\/(\d+)/.exec(historyHtml)[1]);

  const review = await app.post(admin, `/admin/results/${analysisId}/review`, {
    reference_label: 'pale_yellow',
    reviewer_correct: 'true',
    reviewer_note: 'looks right',
  });
  assert.equal(review.res.status, 303);
  const evaluation = await app.get(admin, '/admin/evaluation?sample_type=urine');
  assert.equal(summaryValue(evaluation.html, 'Labeled'), '1');

  assert.equal(app.context.credits.balance(visitor.id), 0);
});
