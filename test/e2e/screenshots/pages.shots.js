import fs from 'node:fs';
import path from 'node:path';
import { SCREENSHOTS_DIR } from '../../../config/root.js';
import {
  ADMIN,
  USERS,
  adminUserPath,
  analyzePhoto,
  confirmRowAction,
  createInvite,
  editPrompt,
  expect,
  resultField,
  saveReview,
  signIn,
  stubReset,
  test,
  unique,
} from '../support/fixtures.js';
import { jpegFile, pngFile } from '../support/images.js';
import { CAPTIONS } from '../../../scripts/shared/screenshot-captions.js';

const OUT_ROOT = SCREENSHOTS_DIR;

test('screenshot every page', async ({ page, openPage, request }, testInfo) => {
  const dir = path.join(OUT_ROOT, testInfo.project.name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  const manifest = [];
  async function shot(target, name, path_) {
    if (path_) await target.goto(path_);
    await target.waitForLoadState('load');
    await expect(target.getByRole('heading').first()).toBeVisible();
    await target.evaluate(() => document.fonts.ready.then(() => undefined));
    const caption = CAPTIONS[name];
    if (!caption) throw new Error(`no caption for screenshot "${name}" in scripts/shared/screenshot-captions.js`);
    n += 1;
    const file = `${String(n).padStart(2, '0')}-${name}.jpg`;
    await target.screenshot({ path: path.join(dir, file), fullPage: true, type: 'jpeg', quality: 82, scale: 'css' });
    manifest.push({ file, ...caption });
  }

  await stubReset(request);

  await shot(page, 'login', '/login');

  await signIn(page, ADMIN);
  await page.goto('/admin/blocks/prompt_urine/edit');
  await editPrompt(page, {
    append: 'Prefer straw_yellow only when the liquid is clearly darker than pale yellow.',
    message: 'Clarify pale vs straw yellow',
  });

  const inviteUrl = await createInvite(page, { label: `for screenshots ${unique('s')}` });
  await shot(page, 'admin-invite-created');

  await page.goto(await adminUserPath(page, USERS.plain.email));
  await page.getByRole('button', { name: /reset link/i }).click();
  const resetUrl = await page.getByLabel('One-time link').inputValue();
  await shot(page, 'admin-reset-link-created');

  const visitor = await openPage();
  await shot(visitor, 'invite-register', new URL(inviteUrl).pathname);
  await shot(visitor, 'reset-password', new URL(resetUrl).pathname);

  const user = await openPage();
  await signIn(user, USERS.front);
  await shot(user, 'not-found', '/no-such-page');
  await shot(user, 'analyze-empty', '/');
  await analyzePhoto(user, await jpegFile('cup.jpg'));
  await expect(resultField(user, 'label')).toBeVisible();
  await shot(user, 'analyze-result');
  await analyzePhoto(user, await pngFile('stool.png'), { sampleType: 'stool' });
  await expect(resultField(user, 'label')).toHaveText('Dark brown');

  await shot(user, 'queue-upload', '/dashboard/analyze');
  await user.locator('#image-input').setInputFiles(await jpegFile('queued.jpg'));
  await shot(user, 'queue-upload-photo-chosen');
  await user.getByRole('button', { name: 'Queue analysis' }).click();
  await expect(user).toHaveURL(/\/dashboard\/jobs\/\d+$/);
  await expect(user.locator('[data-field="label"]')).toBeVisible({ timeout: 20_000 });
  await shot(user, 'job-done');

  await shot(user, 'dashboard', '/dashboard');
  await shot(user, 'history', '/dashboard/history');
  const detail = await user.locator('a[href^="/dashboard/history/"]').first().getAttribute('href');
  await shot(user, 'history-detail', detail);
  await confirmRowAction(user, 'Move to Trash');
  await expect(user).toHaveURL(/notice=trashed/);
  await shot(user, 'trash', '/dashboard/trash');
  await shot(user, 'account', '/account');

  await page.goto('/admin/results?sample_type=urine');
  await page.locator('[data-result-row]').first().getByRole('link', { name: 'View' }).click();
  await saveReview(page, { label: 'straw_yellow', note: 'Matches the reference chart.' });
  await shot(page, 'admin-result-review');

  await shot(page, 'admin-overview', '/admin');
  await shot(page, 'admin-users', '/admin/users');
  const userPath = await adminUserPath(page, USERS.front.email);
  await shot(page, 'admin-user-detail', userPath);
  await shot(page, 'admin-user-delete-confirm', `${userPath}/delete`);
  await shot(page, 'admin-user-env-admin', await adminUserPath(page, ADMIN.email));
  await shot(page, 'admin-invites', '/admin/invites');
  await shot(page, 'admin-prompts', '/admin/prompts');
  await shot(page, 'admin-prompt-history', '/admin/blocks/prompt_urine');
  await shot(page, 'admin-prompt-edit', '/admin/blocks/prompt_urine/edit');
  await shot(page, 'admin-prompt-compare', '/admin/blocks/prompt_urine/diff?a=0&b=1');
  await shot(page, 'admin-prompt-code-default', '/admin/blocks/prompt_urine/default');
  await shot(page, 'admin-explanations', '/admin/explanations');
  await shot(page, 'admin-explanations-edit', '/admin/blocks/explanations/edit');
  await shot(page, 'admin-settings', '/admin/settings');
  await shot(page, 'admin-results', '/admin/results');
  await shot(page, 'admin-evaluation', '/admin/evaluation');
  await shot(page, 'admin-account', '/account');

  await user.goto('/dashboard/history');
  await user.locator('a[href^="/dashboard/history/"]').first().click();
  await user.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(user.getByRole('status')).toContainText('Share link created.');
  await shot(user, 'history-share-strip');
  const shareUrl = await user.locator('[data-share-url]').inputValue();
  await shot(visitor, 'share-public', new URL(shareUrl).pathname);
  await shot(visitor, 'share-unavailable', '/s/this-link-does-not-exist');
  await shot(page, 'admin-shares', '/admin/shares');
  await page.locator('[data-share-row]').first().getByRole('link', { name: 'Details' }).click();
  await shot(page, 'admin-share-detail');

  expect(n).toBeGreaterThan(30);
  fs.writeFileSync(
    path.join(dir, 'manifest.json'),
    `${JSON.stringify({ project: testInfo.project.name, capturedAt: new Date().toISOString(), shots: manifest }, null, 2)}\n`,
  );
});
