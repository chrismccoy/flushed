import {
  USERS,
  balance,
  confirmRowAction,
  dropFile,
  expect,
  historyRow,
  signIn,
  stubNext,
  stubReset,
  test,
} from './support/fixtures.js';
import { jpegFile, textFile } from './support/images.js';

async function queueUpload(page, sampleType, file) {
  await page.goto('/dashboard/analyze');
  await page.locator(`[data-sample-type="${sampleType}"]`).click();
  await expect(page.locator(`[data-sample-type="${sampleType}"]`)).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#image-input').setInputFiles(file);
  await expect(page.locator('#preview')).toBeVisible();
  await page.getByRole('button', { name: 'Queue analysis' }).click();
  await expect(page).toHaveURL(/\/dashboard\/jobs\/\d+$/);
}

test.beforeEach(async ({ page, request }) => {
  await stubReset(request);
  await signIn(page, USERS.queue);
});

test('a queued upload shows Processing…, then the result after the page refreshes', async ({ page, request }) => {
  await page.goto('/dashboard');
  const start = await balance(page);

  await stubNext(request, { delayMs: 4000 });
  await queueUpload(page, 'stool', await jpegFile('queued.jpg'));
  const jobUrl = page.url();

  await expect(page.getByRole('status').filter({ hasText: 'Processing…' })).toBeVisible();
  await expect(page.locator('meta[http-equiv="refresh"]')).toHaveAttribute('content', '3');

  await expect(page.locator('[data-field="label"]')).toHaveText('Dark brown', { timeout: 20_000 });
  expect(page.url()).toBe(jobUrl);
  await expect(page.locator('meta[http-equiv="refresh"]')).toHaveCount(0);
  await expect(page.locator('[data-field="clarity"]')).toHaveText('surface uniform');
  await expect(page.locator('[data-field="disclaimer"]')).toContainText(
    'This is general information, not a diagnosis.',
  );
  await expect(page.locator('[data-balance-label]').first()).toHaveText(`${start - 1} credits`);

  await page.getByRole('link', { name: 'Open in history' }).click();
  await expect(page).toHaveURL(/\/dashboard\/history\/\d+$/);
  const detailPath = new URL(page.url()).pathname;
  await expect(page.locator('[data-field="label"]')).toHaveText('Dark brown');

  await page.goto('/dashboard/history');
  const row = historyRow(page, detailPath);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Dark brown');
  await row.getByRole('link', { name: 'View' }).click();
  await expect(page).toHaveURL(new RegExp(`${detailPath}$`));

  await page.getByRole('button', { name: 'Move to Trash', exact: true }).click();
  await expect(page.getByText('Move this result to Trash?')).toBeVisible();
  await page.getByRole('button', { name: 'No' }).click();
  await expect(page.getByText('Move this result to Trash?')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Move to Trash', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Move to Trash', exact: true }).click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page).toHaveURL(/\/dashboard\/history\?notice=trashed$/);
  await expect(page.getByRole('status')).toContainText('Moved to Trash.');
  await expect(page.locator(`[data-history-row] a[href="${detailPath}"]`)).toHaveCount(0);

  await page.goto(jobUrl);
  await expect(page.getByText('This result is in your Trash.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Trash' })).toHaveAttribute('href', '/dashboard/trash');
});

test('a failed analysis shows the error on the job page and refunds the credit', async ({ page, request }) => {
  await page.goto('/dashboard');
  const start = await balance(page);

  await stubNext(request, { delayMs: 1000, failStatus: 400 });
  await queueUpload(page, 'urine', await jpegFile('will-fail.jpg'));

  await expect(page.getByRole('alert')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Your credit was refunded.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Try again' })).toBeVisible();
  await expect(page.locator('[data-balance-label]').first()).toHaveText(`${start} credits`);
});

test('the queue page uses the same drop zone: a dropped photo is queued with the chosen sample type', async ({
  page,
  request,
}) => {
  await page.goto('/dashboard/analyze');
  await expect(page.locator('#drop-zone')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Queue analysis' })).toBeDisabled();

  await page.locator('[data-sample-type="stool"]').click();
  await dropFile(page, await jpegFile('dropped-queue.jpg'));

  await expect(page.locator('#file-name')).toHaveText('dropped-queue.jpg');
  await page.getByRole('button', { name: 'Queue analysis' }).click();
  await expect(page).toHaveURL(/\/dashboard\/jobs\/\d+$/);
  await expect(page.locator('[data-field="label"]')).toHaveText('Dark brown', { timeout: 20_000 });
});

test('the queue page rejects a non-image pick before upload', async ({ page }) => {
  await page.goto('/dashboard/analyze');
  await page.locator('#image-input').setInputFiles(textFile('notes.txt', 'hello'));
  await expect(page.locator('#upload-error')).toContainText('Use a JPEG, PNG or WebP photo.');
  await expect(page.getByRole('button', { name: 'Queue analysis' })).toBeDisabled();
});

test('history rows have View and an inline-confirmed Move to Trash', async ({ page }) => {
  await queueUpload(page, 'urine', await jpegFile('row-delete.jpg'));
  await expect(page.locator('[data-field="label"]')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: 'Open in history' }).click();
  const detailPath = new URL(page.url()).pathname;

  await page.goto('/dashboard/history');
  const row = historyRow(page, detailPath);
  await expect(row.getByRole('link', { name: 'View' })).toBeVisible();
  await row.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(row.getByText('Move to Trash?')).toBeVisible();
  await expect(row.getByRole('link', { name: 'View' })).toBeHidden();
  await row.getByRole('button', { name: 'No' }).click();
  await expect(row.getByRole('link', { name: 'View' })).toBeVisible();

  await confirmRowAction(row, 'Delete', { question: 'Move to Trash?' });
  await expect(page).toHaveURL(/\/dashboard\/history\?notice=trashed$/);
  await expect(page.locator(`[data-history-row] a[href="${detailPath}"]`)).toHaveCount(0);
});

test('a page restored from the back-forward cache can submit again', async ({ page }) => {
  await page.goto('/dashboard/analyze');
  await page.locator('#image-input').setInputFiles(await jpegFile('bfcache.jpg'));
  const button = page.getByRole('button', { name: 'Queue analysis' });
  await expect(button).toBeEnabled();

  await page.evaluate(() => {
    const form = document.querySelector('#queue-form');
    form.addEventListener('submit', (event) => event.preventDefault());
    form.requestSubmit();
  });
  await expect(button).toBeDisabled();

  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(button).toBeEnabled();
});
