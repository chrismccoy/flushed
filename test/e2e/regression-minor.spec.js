import fs from 'node:fs';
import { PROJECT_ROOT } from '../../config/root.js';
import { USERS, expect, signIn, test } from './support/fixtures.js';

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
const GALLERY_ORIGIN = 'http://gallery.test';

test('#16 the drop zone stays highlighted while the drag moves over its child elements', async ({ page }) => {
  await signIn(page, USERS.queue);
  await page.goto('/dashboard/analyze');
  const zone = page.locator('#drop-zone');
  const fire = (selector, type) =>
    page.evaluate(
      ({ selector, type }) => {
        const target = document.querySelector(selector);
        target.dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }),
        );
      },
      { selector, type },
    );

  await fire('#drop-zone', 'dragenter');
  await expect(zone).toHaveClass(/border-brand-600/);
  await fire('#drop-zone > span', 'dragenter');
  await fire('#drop-zone', 'dragleave');
  await expect(zone).toHaveClass(/border-brand-600/);

  await fire('#drop-zone', 'dragenter');
  await fire('#drop-zone > span', 'dragleave');
  await expect(zone).toHaveClass(/border-brand-600/);
  await fire('#drop-zone', 'dragleave');
  await expect(zone).not.toHaveClass(/border-brand-600/);

  await fire('#drop-zone', 'dragenter');
  await fire('#drop-zone > span', 'dragenter');
  await fire('#drop-zone > span', 'drop');
  await expect(zone).not.toHaveClass(/border-brand-600/);
  await fire('#drop-zone', 'dragenter');
  await expect(zone).toHaveClass(/border-brand-600/);
  await fire('#drop-zone', 'dragleave');
  await expect(zone).not.toHaveClass(/border-brand-600/);
});

test.describe('screenshot gallery lightbox', () => {
  test.beforeEach(async ({ page }) => {
    const lightbox = fs.readFileSync(`${PROJECT_ROOT}/src/gallery/lightbox.html`, 'utf8');
    const script = fs.readFileSync(`${PROJECT_ROOT}/src/gallery/gallery.js`, 'utf8');
    const gif = Buffer.from(PIXEL.split(',')[1], 'base64');
    await page.route(`${GALLERY_ORIGIN}/**`, (route) =>
      route.request().url().endsWith('/')
        ? route.fulfill({
            contentType: 'text/html',
            body:
              `<!doctype html><title>Gallery</title><button id="before">before</button>` +
              `<figure data-shot data-title="Login"><a id="card-1" href="desktop/01-login.jpg">one</a></figure>` +
              `<figure data-shot data-title="Trash"><a id="card-2" href="desktop/02-trash.jpg">two</a></figure>` +
              `${lightbox}`,
          })
        : route.fulfill({ contentType: 'image/gif', body: gif }),
    );
    await page.goto(`${GALLERY_ORIGIN}/screenshots/`);
    await page.addScriptTag({ content: script });
  });

  test('#17 the Save link downloads under the base name of the shot, without a path slash', async ({ page }) => {
    await page.locator('#card-2').click();
    await expect(page.locator('#lightbox')).toBeVisible();
    await expect(page.locator('#lb-save')).toHaveAttribute('download', '02-trash.jpg');
    await expect(page.locator('#lb-save')).toHaveAttribute('href', 'desktop/02-trash.jpg');
  });

  test('#17 opening the lightbox moves focus into it, and closing returns focus to the card', async ({ page }) => {
    await page.locator('#card-1').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#lightbox')).toBeVisible();
    await expect(page.locator('#lb-close')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#lightbox')).toBeHidden();
    await expect(page.locator('#card-1')).toBeFocused();
  });

  test('#17 Tab and Shift+Tab stay inside the open lightbox', async ({ page }) => {
    await page.locator('#card-1').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#lb-close')).toBeFocused();
    const inside = () => page.evaluate(() => document.getElementById('lightbox').contains(document.activeElement));

    for (let i = 0; i < 14; i += 1) {
      await page.keyboard.press('Tab');
      expect(await inside()).toBe(true);
    }
    for (let i = 0; i < 14; i += 1) {
      await page.keyboard.press('Shift+Tab');
      expect(await inside()).toBe(true);
    }

    const last = page.locator('#lb-strip button').last();
    await last.focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#lb-save')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(last).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.locator('#card-1')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#card-2')).toBeFocused();
  });
});

test('#18 Escape cancels an open confirm panel and returns focus to the danger button', async ({ page }) => {
  const script = fs.readFileSync(`${PROJECT_ROOT}/public/js/inline-confirm.js`, 'utf8');
  await page.setContent(
    `<div data-confirm>` +
      `<a data-confirm-hide href="#">Restore</a>` +
      `<button type="button" data-confirm-open>Delete</button>` +
      `<span data-confirm-panel hidden><span>Delete forever?</span>` +
      `<form method="post" action="/nowhere"><button type="submit">Yes</button></form>` +
      `<button type="button" data-confirm-cancel>No</button></span>` +
      `</div>`,
  );
  await page.addScriptTag({ content: script });
  const panel = page.locator('[data-confirm-panel]');
  const openBtn = page.locator('[data-confirm-open]');

  await openBtn.click();
  await expect(panel).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yes' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(openBtn).toBeVisible();
  await expect(page.locator('[data-confirm-hide]')).toBeVisible();
  await expect(openBtn).toBeFocused();

  await openBtn.click();
  await page.locator('body').click({ position: { x: 300, y: 300 } });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(openBtn).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(openBtn).toBeVisible();
});
