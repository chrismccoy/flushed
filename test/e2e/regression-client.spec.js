import fs from 'node:fs';
import { PROJECT_ROOT } from '../../config/root.js';
import { USERS, dropFile, expect, signIn, test } from './support/fixtures.js';
import { jpegFile } from './support/images.js';

const NO_PHOTO_HINT = 'Choose a photo first.';

test.describe('photo picker on the queue page', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, USERS.queue);
  });

  test('#27 cancelling the file dialog after a choice clears the photo and disables the button', async ({ page }) => {
    await page.goto('/dashboard/analyze');
    const button = page.locator('#queue-button');
    await page.locator('#image-input').setInputFiles(await jpegFile('first.jpg'));
    await expect(page.locator('#preview')).toBeVisible();
    await expect(button).toBeEnabled();

    await page.locator('#image-input').setInputFiles([]);
    await expect(button).toBeDisabled();
    await expect(page.locator('#preview-wrap')).toBeHidden();
    await expect(page.locator('#file-name')).toHaveText('');
  });

  test('#28 a drop that cannot reach the file input shows the no-photo error and does not submit', async ({ page }) => {
    await page.goto('/dashboard/analyze');
    const dataTransfer = await transferOf(page, await jpegFile('dropped.jpg'));
    await page.evaluate(() => {
      window.DataTransfer = function () {
        throw new TypeError('Illegal constructor');
      };
    });
    await page.locator('#drop-zone').dispatchEvent('drop', { dataTransfer });

    await expect(page.locator('#upload-error')).toBeVisible();
    await expect(page.locator('#upload-error [data-error-text]')).toHaveText(NO_PHOTO_HINT);
    await expect(page.locator('#queue-button')).toBeDisabled();
    await page.locator('#queue-form').evaluate((form) => form.requestSubmit());
    await expect(page).toHaveURL(/\/dashboard\/analyze$/);
    await expect(page.locator('#upload-error [data-error-text]')).toHaveText(NO_PHOTO_HINT);
  });

  test('#28 a drop that reaches the file input still queues normally', async ({ page }) => {
    await page.goto('/dashboard/analyze');
    await dropFile(page, await jpegFile('dropped-ok.jpg'));
    await expect(page.locator('#preview')).toBeVisible();
    await expect(page.locator('#upload-error')).toBeHidden();
    await expect(page.locator('#queue-button')).toBeEnabled();
    expect(await page.locator('#image-input').evaluate((input) => input.files.length)).toBe(1);
  });

  test('#29 an empty data-accept-types accepts no file, not files with an empty type', async ({ page }) => {
    await page.route('**/dashboard/analyze', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(/data-accept-types="[^"]*"/, 'data-accept-types=""');
      await route.fulfill({ response, body });
    });
    await page.goto('/dashboard/analyze');
    await expect(page.locator('[data-photo-picker]')).toHaveAttribute('data-accept-types', '');
    await dropFile(page, { name: 'untyped', mimeType: '', buffer: (await jpegFile()).buffer });

    await expect(page.locator('#upload-error')).toBeVisible();
    await expect(page.locator('#upload-error [data-error-text]')).toHaveText(/JPEG, PNG or WebP/);
    await expect(page.locator('#preview-wrap')).toBeHidden();
    await expect(page.locator('#queue-button')).toBeDisabled();
  });
});

test('#27 on the front page, cancelling the file dialog disables Analyze', async ({ page }) => {
  await signIn(page, USERS.front);
  await page.goto('/');
  const button = page.locator('#analyze-button');
  await page.locator('#image-input').setInputFiles(await jpegFile('front-first.jpg'));
  await expect(button).toBeEnabled();
  await page.locator('#image-input').setInputFiles([]);
  await expect(button).toBeDisabled();
  await expect(page.locator('#preview-wrap')).toBeHidden();
});

test('#41 the gallery lightbox skips a figure without an image link', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const lightbox = fs.readFileSync(`${PROJECT_ROOT}/src/gallery/lightbox.html`, 'utf8');
  const script = fs.readFileSync(`${PROJECT_ROOT}/src/gallery/gallery.js`, 'utf8');
  const pixel = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  await page.setContent(
    `<figure data-shot data-title="No link"><img alt="" src="${pixel}"></figure>` +
      `<figure data-shot data-title="Linked"><a href="${pixel}">open</a></figure>${lightbox}`,
  );
  await page.addScriptTag({ content: script });
  expect(errors).toEqual([]);

  await page.getByRole('link', { name: 'open' }).click();
  await expect(page.locator('#lightbox')).toBeVisible();
  await expect(page.locator('#lb-counter')).toHaveText('1 / 1');
  await expect(page.locator('#lb-title')).toHaveText('Linked');
});

function transferOf(page, { name, mimeType, buffer }) {
  return page.evaluateHandle(
    ({ base64, fileName, type }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], fileName, { type }));
      return transfer;
    },
    { base64: buffer.toString('base64'), fileName: name, type: mimeType },
  );
}
