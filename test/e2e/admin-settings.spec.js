import { expect, setSwitches, signInAdmin, test } from './support/fixtures.js';

const toggle = (page, title) => page.getByRole('checkbox', { name: title });
const switchLabel = (page, title) => page.locator('label').filter({ has: toggle(page, title) });

test.afterEach(async ({ page }) => {
  await page.goto('/admin/settings');
  if (await page.getByLabel('Remove stored key').count()) {
    await page.getByLabel('Remove stored key').check();
  }
  await page.getByRole('button', { name: 'Save settings' }).click();
  await setSwitches(page, []);
});

test('switches and the model choice are saved and shown as in effect', async ({ page }) => {
  await signInAdmin(page);
  await setSwitches(page, []);
  const status = page.locator('[data-widget="status"]');
  await expect(status).toContainText('(default)');

  await switchLabel(page, 'Use selected model').click();
  await switchLabel(page, 'Use edited stool prompt').click();
  await expect(toggle(page, 'Use selected model')).toBeChecked();
  await page.getByLabel('OpenAI model').selectOption('gpt-6.2-astra');
  await page.getByRole('button', { name: 'Save settings' }).click();

  await expect(page).toHaveURL(/\/admin\/settings\?notice=saved$/);
  await expect(page.getByRole('status')).toHaveText('Settings saved.');
  await page.reload();
  await expect(toggle(page, 'Use selected model')).toBeChecked();
  await expect(toggle(page, 'Use edited stool prompt')).toBeChecked();
  await expect(toggle(page, 'Use edited urine prompt')).not.toBeChecked();
  await expect(page.getByLabel('OpenAI model')).toHaveValue('gpt-6.2-astra');
  await expect(status).toContainText('gpt-6.2-astra');
  await expect(status).toContainText('(settings)');

  await switchLabel(page, 'Use selected model').click();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(toggle(page, 'Use selected model')).not.toBeChecked();
  await expect(status).toContainText('(default)');
  await expect(page.getByLabel('OpenAI model')).toHaveValue('gpt-6.2-astra');
});

test('a saved API key is shown only as a masked hint and never appears in the page', async ({ page }) => {
  const apiKey = 'sk-e2e-secret-ABCDEFGH12345678wxyz';
  await signInAdmin(page);
  await page.goto('/admin/settings');
  await expect(page.locator('[data-widget="status"]')).toContainText('.env key');

  await switchLabel(page, 'Use stored API key').click();
  await page.getByLabel('OpenAI API key').fill(apiKey);
  await page.getByRole('button', { name: 'Save settings' }).click();

  await expect(page.getByRole('status')).toHaveText('Settings saved.');
  await expect(page.getByText('Stored key: ••••wxyz')).toBeVisible();
  await expect(page.locator('[data-widget="status"]')).toContainText('Stored key');
  await expect(page.getByLabel('OpenAI API key')).toHaveValue('');
  await expect(page.getByLabel('Remove stored key')).toBeVisible();

  const html = await page.content();
  expect(html).not.toContain(apiKey);
  expect(html).not.toContain('ABCDEFGH12345678');
  const raw = await (await page.request.get('/admin/settings')).text();
  expect(raw).toContain('••••wxyz');
  expect(raw).not.toContain(apiKey);
});
