import {
  analyzePhoto,
  confirmRowAction,
  expect,
  resultField,
  saveReview,
  signInAdmin,
  test,
} from './support/fixtures.js';
import { jpegFile } from './support/images.js';

const strawRow = (page) =>
  page
    .locator('table:not([data-confusion]) tbody tr')
    .filter({ has: page.locator('td:first-child', { hasText: /^\s*Straw yellow\s*$/ }) });
const summary = (page, term) =>
  page
    .locator('dl div')
    .filter({ has: page.locator('dt', { hasText: term }) })
    .locator('dd');

test('a reviewed result with a reference label is counted on the evaluation page', async ({ page }) => {
  await signInAdmin(page);

  await page.goto('/admin/evaluation?sample_type=urine');
  const before = Number(await summary(page, 'Labeled').textContent());
  const strawBefore = Number(await strawRow(page).locator('td').last().textContent());

  await page.goto('/');
  await analyzePhoto(page, await jpegFile('review-me.jpg'));
  await expect(resultField(page, 'label')).toHaveText('Straw yellow');

  await page.goto('/admin/results?sample_type=urine');
  const row = page.locator('[data-result-row]').first();
  await expect(row).toContainText('E2E Admin');
  await expect(row).toContainText('No');
  await row.getByRole('link', { name: 'View' }).click();
  await expect(page).toHaveURL(/\/admin\/results\/\d+$/);
  const resultPath = new URL(page.url()).pathname;

  await saveReview(page, { label: 'straw_yellow', note: 'Matches the cup in daylight.' });

  await expect(page).toHaveURL(new RegExp(`${resultPath}\\?notice=reviewed$`));
  await expect(page.getByRole('status')).toHaveText('Review saved.');
  await expect(page.getByLabel('Reference label')).toHaveValue('straw_yellow');
  await expect(page.getByRole('radio', { name: 'Correct', exact: true })).toBeChecked();
  await expect(page.getByLabel('Note')).toHaveValue('Matches the cup in daylight.');

  await page.goto('/admin/results?sample_type=urine');
  await expect(page.locator(`[data-result-row]:has(a[href="${resultPath}"])`)).toContainText('Yes');

  await page.goto('/admin/evaluation?sample_type=urine');
  await expect(summary(page, 'Labeled')).toHaveText(String(before + 1));
  await expect(strawRow(page).locator('td').last()).toHaveText(String(strawBefore + 1));
  if (before === 0) {
    await expect(summary(page, 'Labeled')).toHaveText('1');
    await expect(summary(page, 'Accuracy')).toHaveText('100.0%');
    await expect(strawRow(page).locator('td')).toHaveText(['Straw yellow', '100.0%', '100.0%', '100.0%', '1']);
  }
  const matrixRow = page
    .locator('[data-confusion] tbody tr')
    .filter({ has: page.locator('th', { hasText: /^\s*Straw yellow\s*$/ }) });
  const strawColumn = await page
    .locator('[data-confusion] thead th')
    .evaluateAll((ths) => ths.findIndex((th) => th.textContent.trim() === 'Straw yellow'));
  await expect(matrixRow.locator('td').nth(strawColumn - 1)).toHaveText(String(strawBefore + 1));

  await page.getByLabel('Sample').selectOption('stool');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(summary(page, 'Labeled')).toHaveText('0');
});

test('the confusion matrix row headers keep the sentence-case category labels', async ({ page }) => {
  await signInAdmin(page);
  await page.goto('/admin/evaluation?sample_type=urine');
  await expect(page.locator('[data-confusion] tbody th').first()).toHaveText('Nearly colorless', {
    useInnerText: true,
  });
});

test("admin Delete on Results asks first, then moves the result to its owner's Trash", async ({ page }) => {
  await signInAdmin(page);
  await page.goto('/');
  await analyzePhoto(page, await jpegFile('delete-me.jpg'));
  await expect(resultField(page, 'label')).toHaveText('Straw yellow');

  await page.goto('/admin/results');
  const row = page.locator('[data-result-row]').first();
  const href = await row.getByRole('link', { name: 'View' }).getAttribute('href');
  const thisRow = page.locator(`[data-result-row]:has(a[href="${href}"])`);

  await thisRow.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(thisRow.getByText('Move to Trash?')).toBeVisible();
  await thisRow.getByRole('button', { name: 'No' }).click();
  await expect(thisRow.getByRole('link', { name: 'View' })).toBeVisible();

  await confirmRowAction(thisRow, 'Delete', { question: 'Move to Trash?' });
  await expect(page).toHaveURL(/\/admin\/results\?notice=trashed$/);
  await expect(page.getByRole('status')).toHaveText('Moved to Trash.');
  await expect(page.locator(`[data-result-row]:has(a[href="${href}"])`)).toHaveCount(0);

  await page.goto('/dashboard/trash');
  const id = href.split('/').pop();
  await expect(page.locator(`[data-trash-row]:has(form[action="/dashboard/trash/${id}/restore"])`)).toHaveCount(1);
});
