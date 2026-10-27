import {
  USERS,
  analyzePhoto,
  balance,
  dropFile,
  expect,
  resultField,
  signIn,
  stubNext,
  stubRequests,
  stubReset,
  test,
} from './support/fixtures.js';
import { disguisedGifFile, gifFile, jpegFile, pngFile, textFile } from './support/images.js';
import { FIXED_DISCLAIMER } from '../../domain/explanations.js';

const DISCLAIMER = FIXED_DISCLAIMER;
const UNSUPPORTED = 'Use a JPEG, PNG or WebP photo.';

test.beforeEach(async ({ page, request }) => {
  await stubReset(request);
  await signIn(page, USERS.front);
  await expect(page).toHaveURL(/\/$/);
});

test('the front page uses the public look, the dashboard the dashboard look', async ({ page }) => {
  await expect(page.locator('header[data-public-header]')).toBeVisible();
  await expect(page.locator('[data-sidebar]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Analyze a photo' })).toBeVisible();

  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator('[data-sidebar]')).toBeAttached();
  await expect(page.locator('header[data-public-header]')).toHaveCount(0);
});

test('a urine photo then a stool photo are analyzed in place, one credit each', async ({ page, request }) => {
  const start = await balance(page);
  const button = page.locator('#analyze-button');
  await expect(button).toBeDisabled();

  await expect(page.locator('[data-sample-type="urine"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#image-input').setInputFiles(await jpegFile('urine-cup.jpg'));
  await expect(page.locator('#preview')).toBeVisible();
  await expect(page.locator('#file-name')).toHaveText('urine-cup.jpg');
  await button.click();

  await expect(resultField(page, 'label')).toHaveText('Straw yellow');
  await expect(resultField(page, 'sample')).toHaveText('urine · predicted category');
  await expect(resultField(page, 'confidence')).toHaveText('high');
  await expect(resultField(page, 'image_quality')).toHaveText('good');
  await expect(resultField(page, 'color_intensity')).toHaveText('mild');
  await expect(resultField(page, 'clarity_title')).toHaveText('Liquid clarity');
  await expect(resultField(page, 'clarity')).toHaveText('transparent');
  await expect(resultField(page, 'limits_wrap')).toBeHidden();
  await expect(resultField(page, 'explanation_items').locator('li').first()).toBeVisible();
  await expect(resultField(page, 'disclaimer')).toHaveText(DISCLAIMER);
  await expect(page.locator('#result-empty')).toBeHidden();
  await expect(page.locator('[data-balance-label]')).toHaveText(`${start - 1} credits`);

  await page.getByRole('button', { name: 'stool' }).click();
  await expect(page.locator('[data-sample-type="stool"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-sample-type="urine"]')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#image-input').setInputFiles(await pngFile('stool.png'));
  await button.click();

  await expect(resultField(page, 'label')).toHaveText('Dark brown');
  await expect(resultField(page, 'sample')).toHaveText('stool · predicted category');
  await expect(resultField(page, 'clarity_title')).toHaveText('Surface appearance');
  await expect(resultField(page, 'clarity')).toHaveText('surface uniform');
  await expect(resultField(page, 'image_quality')).toHaveText('limited');
  await expect(resultField(page, 'limiting_factors')).toContainText('Warm indoor lighting');
  await expect(resultField(page, 'disclaimer')).toHaveText(DISCLAIMER);
  await expect(page.locator('[data-balance-label]')).toHaveText(`${start - 2} credits`);

  const sent = await stubRequests(request);
  expect(sent.map((r) => r.format)).toEqual(['urine_color_classification', 'stool_color_classification']);

  await page.reload();
  await expect(page.locator('[data-balance-label]')).toHaveText(`${start - 2} credits`);
});

test('the result shows practical tips, when to seek care and sources', async ({ page }) => {
  await analyzePhoto(page, await jpegFile('tips-urine.jpg'));
  await expect(resultField(page, 'label')).toHaveText('Straw yellow');
  await expect(resultField(page, 'health_tips')).toBeVisible();
  expect(await page.locator('[data-field="health_tip_items"] li').count()).toBeGreaterThanOrEqual(1);
  await expect(resultField(page, 'seek_care')).toBeVisible();
  const links = page.locator('[data-field="health_sources"] a');
  expect(await links.count()).toBeGreaterThanOrEqual(1);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }

  await page.setViewportSize({ width: 390, height: 844 });
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(390);
});

test('the result shows the reference color chart with the predicted category selected', async ({ page }) => {
  const chart = resultField(page, 'chart');
  const tiles = chart.getByRole('listitem');

  await analyzePhoto(page, await jpegFile('chart-urine.jpg'));
  await expect(resultField(page, 'label')).toHaveText('Straw yellow');
  await expect(chart.getByRole('heading', { name: 'Reference color chart' })).toBeVisible();
  await expect(chart).toContainText('The selected category is outlined and marked with a check.');
  await expect(chart).toContainText('Colors are illustrative reference swatches, not calibrated medical standards.');
  await expect(tiles).toHaveCount(10);
  await expect(tiles.first()).toHaveText('Nearly colorless');
  await expect(chart.locator('[data-selected="true"]')).toHaveCount(1);
  const selected = chart.getByRole('listitem', { name: 'Straw yellow, predicted category' });
  await expect(selected).toBeVisible();
  await expect(selected).toHaveClass(/chart-tile-selected/);
  await expect(selected).toContainText('✓');
  await expect(selected.locator('.chart-swatch')).toHaveClass(/swatch-urine-straw_yellow/);
  await expect(resultField(page, 'chart_status')).toHaveText('Selected: Straw yellow');
  await expect(selected.locator('.chart-swatch')).toHaveCSS('background-color', 'rgb(239, 212, 90)');

  const columns = await chart
    .locator('[data-field="chart_grid"]')
    .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  const width = page.viewportSize().width;
  expect(columns).toBe(width >= 640 ? 3 : 2);

  await analyzePhoto(page, await pngFile('chart-stool.png'), { sampleType: 'stool' });
  await expect(resultField(page, 'label')).toHaveText('Dark brown');
  await expect(tiles).toHaveCount(9);
  await expect(chart.locator('[data-selected="true"]')).toHaveCount(1);
  await expect(chart.getByRole('listitem', { name: 'Dark brown, predicted category' })).toBeVisible();
  await expect(resultField(page, 'chart_status')).toHaveText('Selected: Dark brown');
});

async function expectNoSelection(page, tileCount) {
  const chart = resultField(page, 'chart');
  await expect(chart.getByRole('heading', { name: 'Reference color chart' })).toBeVisible();
  await expect(chart.getByRole('listitem')).toHaveCount(tileCount);
  await expect(chart.locator('[data-selected="true"]')).toHaveCount(0);
  await expect(chart.locator('.chart-tile-selected')).toHaveCount(0);
  await expect(chart.locator('[aria-label$=", predicted category"]')).toHaveCount(0);
  await expect(chart).not.toContainText('✓');
  await expect(resultField(page, 'chart_status')).toHaveText('No reliable color selected');
  await expect(resultField(page, 'chart_status')).toHaveClass(/chart-status-none/);
}

test('an inconclusive result shows the chart with no tile selected', async ({ page, request }) => {
  await stubNext(request, {
    result: {
      sample_detected: false,
      classification: 'inconclusive',
      confidence: 'low',
      image_quality: 'inconclusive',
    },
  });
  await analyzePhoto(page, await jpegFile('chart-inconclusive.jpg'));
  await expect(resultField(page, 'label')).toHaveText('Inconclusive');
  await expectNoSelection(page, 10);
});

test('a colour result with inconclusive image quality selects no tile', async ({ page, request }) => {
  await stubNext(request, { result: { classification: 'green', image_quality: 'inconclusive', confidence: 'low' } });
  await analyzePhoto(page, await pngFile('chart-quality.png'), { sampleType: 'stool' });
  await expect(resultField(page, 'label')).toHaveText('Green');
  await expect(resultField(page, 'image_quality')).toHaveText('inconclusive');
  await expectNoSelection(page, 9);
});

test('a GIF or a text file is refused in the browser and nothing is sent', async ({ page, request }) => {
  const start = await balance(page);
  const error = page.locator('#upload-error');

  await page.locator('#image-input').setInputFiles(gifFile());
  await expect(error).toBeVisible();
  await expect(error).toHaveText(UNSUPPORTED);
  await expect(page.locator('#preview-wrap')).toBeHidden();
  await expect(page.locator('#analyze-button')).toBeDisabled();

  await page.locator('#image-input').setInputFiles(textFile());
  await expect(error).toHaveText(UNSUPPORTED);
  await expect(page.locator('#analyze-button')).toBeDisabled();

  expect(await stubRequests(request)).toEqual([]);
  await page.reload();
  expect(await balance(page)).toBe(start);
});

test('a GIF disguised as a PNG is refused by the server and no credit is spent', async ({ page, request, guard }) => {
  guard.allow(/status of 415/);
  const start = await balance(page);

  await page.locator('#image-input').setInputFiles(disguisedGifFile());
  await expect(page.locator('#analyze-button')).toBeEnabled();
  const response = page.waitForResponse((r) => r.url().endsWith('/analyze') && r.request().method() === 'POST');
  await page.locator('#analyze-button').click();
  expect((await response).status()).toBe(415);

  await expect(page.locator('#upload-error')).toHaveText(UNSUPPORTED);
  await expect(page.locator('#result-slot')).toBeHidden();
  await expect(page.locator('[data-balance-label]')).toHaveText(`${start} credits`);
  expect(await stubRequests(request)).toEqual([]);
  await page.reload();
  expect(await balance(page)).toBe(start);
});

test('an expired session shows "Sign in to continue." with a sign-in link, and nothing is sent', async ({
  page,
  request,
  guard,
}) => {
  guard.allow(/status of 401/);
  await page.context().clearCookies({ name: 'sid' });

  await page.locator('#image-input').setInputFiles(await jpegFile('expired.jpg'));
  const response = page.waitForResponse((r) => r.url().endsWith('/analyze') && r.request().method() === 'POST');
  await page.locator('#analyze-button').click();
  expect((await response).status()).toBe(401);

  const error = page.locator('#upload-error');
  await expect(error).toHaveText('Sign in to continue. Sign in');
  await expect(error.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  await expect(page.locator('#result-slot')).toBeHidden();
  expect(await stubRequests(request)).toEqual([]);
});

test('a photo dropped on the drop zone is analyzed', async ({ page }) => {
  const start = await balance(page);
  await dropFile(page, await jpegFile('dropped.jpg'));

  await expect(page.locator('#file-name')).toHaveText('dropped.jpg');
  await expect(page.locator('#preview')).toBeVisible();
  await page.locator('#analyze-button').click();
  await expect(resultField(page, 'label')).toHaveText('Straw yellow');
  await expect(page.locator('[data-balance-label]')).toHaveText(`${start - 1} credits`);
});

test('a non-JSON reply shows the busy label while pending, then the server-provided failure message', async ({
  page,
}) => {
  const button = page.locator('#analyze-button');
  await page.locator('#image-input').setInputFiles(await jpegFile('offline.jpg'));
  const { promise: held, resolve: releaseRequest } = Promise.withResolvers();
  await page.route('**/analyze', async (route) => {
    await held;
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<p>proxy page</p>' });
  });

  await button.click();
  await expect(button.locator('[data-label]')).toHaveText('Analyzing…');
  releaseRequest();

  await expect(page.locator('#upload-error [data-error-text]')).toHaveText(
    'Something went wrong while analyzing your photo. Please try again.',
  );
  await expect(button.locator('[data-label]')).toHaveText('Analyze color');
});
