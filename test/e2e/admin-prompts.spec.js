import {
  analyzePhoto,
  editPrompt,
  expect,
  resultField,
  setSwitches,
  signInAdmin,
  stubRequests,
  stubReset,
  test,
  unique,
} from './support/fixtures.js';
import { jpegFile } from './support/images.js';

const URINE_SWITCH = 'Use edited urine prompt';

test.afterEach(async ({ page }) => {
  await setSwitches(page, []);
});

test('edit the urine prompt, activate it in Settings, diff it, restore the code default', async ({ page, request }) => {
  await signInAdmin(page);
  await setSwitches(page, []);
  const marker = `E2E marker line ${unique('prompt')}`;
  const message = `e2e: add marker ${unique('msg')}`;

  await page.goto('/admin/prompts');
  const card = page.locator('[data-block="prompt_urine"]');
  await expect(card).toContainText('Code default');
  await card.getByRole('link', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/\/admin\/blocks\/prompt_urine\/edit$/);
  const original = await editPrompt(page, { append: marker, message });
  expect(original.length).toBeGreaterThan(0);

  await expect(page).toHaveURL(/\/admin\/blocks\/prompt_urine\?notice=saved$/);
  await expect(page.getByRole('status')).toHaveText('Changes saved.');
  const saved = page.locator('tbody tr').first();
  await expect(saved).toContainText(message);
  await expect(saved).toContainText('Latest');
  const version = Number(await saved.getAttribute('data-version'));
  expect(version).toBeGreaterThanOrEqual(1);
  await expect(saved).toContainText(`v${version}`);
  const codeDefault = page.locator('tr[data-version="0"]');

  await expect(saved).toHaveAttribute('data-active', 'false');
  await expect(saved.getByText('Active', { exact: true })).toHaveCount(0);
  await expect(codeDefault).toHaveAttribute('data-active', 'true');

  await setSwitches(page, [URINE_SWITCH]);
  await expect(page.locator('[data-widget="status"]')).toContainText('Admin edit');
  await page.goto('/admin/blocks/prompt_urine');
  await expect(saved).toHaveAttribute('data-active', 'true');
  await expect(saved.getByText('Active', { exact: true })).toBeVisible();
  await expect(codeDefault).toHaveAttribute('data-active', 'false');

  await stubReset(request);
  await page.goto('/');
  await analyzePhoto(page, await jpegFile());
  await expect(resultField(page, 'label')).toHaveText('Straw yellow');
  const [sent] = await stubRequests(request);
  expect(sent.instructions).toContain(marker);

  await page.goto('/admin/blocks/prompt_urine');
  await codeDefault.getByRole('link', { name: 'Diff vs current' }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/blocks/prompt_urine/diff\\?a=0&b=${version}$`));
  await expect(page.locator('.diff-added')).toHaveCount(1);
  await expect(page.locator('.diff-added')).toContainText(marker);
  await expect(page.locator('.diff-removed')).toHaveCount(0);

  await page.goto('/admin/blocks/prompt_urine');
  await page.getByLabel('Compare').selectOption('0');
  await page.getByLabel('with').selectOption(String(version));
  await page.getByRole('button', { name: 'Show diff' }).click();
  await expect(page.locator('.diff-added')).toContainText(marker);

  await page.goto('/admin/blocks/prompt_urine');
  await codeDefault.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('status')).toHaveText('Version restored.');
  const restored = page.locator('tbody tr').first();
  await expect(restored).toHaveAttribute('data-version', String(version + 1));
  await expect(restored).toContainText('Restore code default');
  await expect(restored).toContainText('restored from code default');
  await expect(restored).toHaveAttribute('data-active', 'true');

  await page.getByRole('link', { name: 'View code default' }).click();
  await expect(page).toHaveURL(/\/admin\/blocks\/prompt_urine\/default$/);
  await expect(page.locator('[data-code-default]')).not.toContainText(marker);
  expect((await page.locator('[data-code-default]').textContent()).trim()).toBe(original.trim());
});

test('saving an unchanged prompt is refused with a message', async ({ page }) => {
  await signInAdmin(page);
  await page.goto('/admin/blocks/prompt_stool');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.goto('/admin/blocks/prompt_stool/edit');
  await page.getByLabel('Commit message').fill('no change');
  await page.getByRole('button', { name: 'Save new version' }).click();
  await expect(page.getByRole('alert')).toHaveText('Nothing changed since the current version.');
  await page.goto('/admin/blocks/prompt_stool');
  await expect(page.locator('tbody tr')).toHaveCount(1);
});
