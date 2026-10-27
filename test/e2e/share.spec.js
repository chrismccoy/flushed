import {
  USERS,
  analyzePhoto,
  confirmRowAction,
  expect,
  setSwitches,
  signIn,
  signInAdmin,
  stubReset,
  test,
} from './support/fixtures.js';
import { jpegFile } from './support/images.js';
import { UNAVAILABLE_MESSAGE } from '../../domain/share-links.js';

const UNAVAILABLE = UNAVAILABLE_MESSAGE;

const setPublicSharing = (adminPage, on) => setSwitches(adminPage, null, { others: { 'Public share links': on } });

async function openAnonymously(browser, url) {
  const context = await browser.newContext();
  const anon = await context.newPage();
  const response = await anon.goto(url);
  return { status: response.status(), anon, close: () => context.close() };
}

test.beforeEach(async ({ request }) => {
  await stubReset(request);
});

test('share, copy, open anonymously, revoke, switch off and on, admin revoke', async ({
  page,
  openPage,
  browser,
  baseURL,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await signIn(page, USERS.share);
  await page.goto('/');
  await analyzePhoto(page, await jpegFile('share-me.jpg'));
  await page.goto('/dashboard/history');
  const detail = await page.locator('[data-history-row] a[href^="/dashboard/history/"]').first().getAttribute('href');
  await page.goto(detail);
  await expect(page.locator('[data-share-strip]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Share link created.');
  const strip = page.locator('[data-share-strip]');
  await expect(strip).toContainText("Anyone with this link can see this result. It doesn't expire.");
  await expect(page.locator('[data-shared-pill]')).toBeVisible();
  const url = await strip.locator('[data-share-url]').inputValue();
  expect(url).toMatch(/\/s\/[\w-]+$/);
  await strip.getByRole('button', { name: /Copy/ }).click();
  await expect(strip.getByRole('button', { name: /Copied/ })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);

  const first = await openAnonymously(browser, url);
  try {
    expect(first.status).toBe(200);
    await expect(first.anon.getByRole('heading', { name: 'Shared result' })).toBeVisible();
    await expect(first.anon.locator('[data-field="label"]')).toBeVisible();
    await expect(first.anon.locator('[data-field="health_tips"]')).toBeVisible();
    await expect(first.anon.getByText(USERS.share.email)).toHaveCount(0);
  } finally {
    await first.close();
  }

  await confirmRowAction(strip, 'Revoke', { question: 'Revoke this link? It stops working at once.' });
  await expect(page.getByRole('status')).toContainText('Share link revoked.');
  await expect(page.locator('[data-share-strip]')).toHaveCount(0);
  const gone = await openAnonymously(browser, url);
  try {
    expect(gone.status).toBe(404);
    await expect(gone.anon.getByText(UNAVAILABLE)).toBeVisible();
  } finally {
    await gone.close();
  }

  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Share link created.');
  const url2 = await page.locator('[data-share-url]').inputValue();
  expect(url2).not.toBe(url);

  const admin = await openPage();
  await signInAdmin(admin);
  try {
    await setPublicSharing(admin, false);
    const off = await openAnonymously(browser, url2);
    try {
      expect(off.status).toBe(404);
      await expect(off.anon.getByText(UNAVAILABLE)).toBeVisible();
    } finally {
      await off.close();
    }
  } finally {
    await setPublicSharing(admin, true);
  }
  const on = await openAnonymously(browser, url2);
  try {
    expect(on.status).toBe(200);
    await expect(on.anon.getByRole('heading', { name: 'Shared result' })).toBeVisible();
  } finally {
    await on.close();
  }

  await admin.goto('/admin/shares');
  const row = admin.locator('[data-share-row]').filter({ hasText: USERS.share.name });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Live');
  await confirmRowAction(row, 'Revoke', { question: 'Revoke this link?' });
  await expect(admin.getByRole('status')).toContainText('Share link revoked.');
  await expect(admin.locator('[data-share-row]').filter({ hasText: USERS.share.name })).toHaveCount(0);
  const revoked = await openAnonymously(browser, url2);
  try {
    expect(revoked.status).toBe(404);
    await expect(revoked.anon.getByText(UNAVAILABLE)).toBeVisible();
  } finally {
    await revoked.close();
  }
  await page.goto(detail);
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
});
