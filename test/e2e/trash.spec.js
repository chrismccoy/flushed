import {
  USERS,
  analyzePhoto,
  confirmRowAction,
  expect,
  historyRow,
  signIn,
  stubReset,
  test,
} from './support/fixtures.js';
import { jpegFile } from './support/images.js';

async function analyze(page, name) {
  await page.goto('/');
  await analyzePhoto(page, await jpegFile(name));
}

const badge = (page) => page.locator('[data-sidebar] [data-nav-count="trash"]');

const historyLinks = (page) =>
  page
    .locator('[data-history-row] a[href^="/dashboard/history/"]')
    .evaluateAll((links) => links.map((a) => a.getAttribute('href')));

test.beforeEach(async ({ page, request }) => {
  await stubReset(request);
  await signIn(page, USERS.trash);
});

test('trash, restore, delete forever and empty trash', async ({ page }) => {
  await analyze(page, 'trash-first.jpg');
  await page.goto('/dashboard/history');
  await expect(badge(page)).toHaveCount(0);
  const [first] = await historyLinks(page);
  expect(first).toMatch(/^\/dashboard\/history\/\d+$/);
  const id = first.split('/').at(-1);
  const row = historyRow(page, first);
  await confirmRowAction(row, 'Delete', { question: 'Move to Trash?' });

  await expect(page).toHaveURL(/\/dashboard\/history\?notice=trashed$/);
  await expect(page.getByRole('status')).toContainText('Moved to Trash.');
  await expect(page.locator(`a[href="${first}"]`)).toHaveCount(0);
  await expect(page.getByText('No results yet.')).toBeVisible();
  await expect(badge(page)).toHaveText('1');

  await page.getByRole('status').getByRole('link', { name: 'Open Trash' }).click();
  await expect(page).toHaveURL(/\/dashboard\/trash$/);
  await expect(page.getByRole('heading', { name: 'Trash', level: 1 })).toBeVisible();
  await expect(page.locator('[data-sidebar] a[aria-current="page"]')).toContainText('Trash');
  const trashRow = page.locator('[data-trash-row]');
  await expect(trashRow).toHaveCount(1);
  await expect(trashRow).toContainText('urine');
  await expect(trashRow).toContainText(/Deleted forever on \d{4}-\d{2}-\d{2}/);
  await expect(trashRow.locator('.swatch')).toBeVisible();

  await trashRow.getByRole('button', { name: 'Restore' }).click();
  await expect(page).toHaveURL(/\/dashboard\/trash\?notice=restored$/);
  await expect(page.getByRole('status')).toHaveText('Result restored.');
  await expect(page.getByText('Trash is empty.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Empty trash' })).toHaveCount(0);
  await expect(badge(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to history' }).click();
  await expect(page).toHaveURL(/\/dashboard\/history$/);
  await expect(page.locator(`[data-history-row] a[href="${first}"]`)).toHaveCount(1);

  await page.goto(first);
  await confirmRowAction(page, 'Move to Trash', { question: 'Move this result to Trash?' });
  await expect(page).toHaveURL(/\/dashboard\/history\?notice=trashed$/);
  await expect(badge(page)).toHaveText('1');

  await page.goto('/dashboard/trash');
  await expect(trashRow).toHaveCount(1);
  await trashRow.getByRole('button', { name: 'Delete forever' }).click();
  await expect(trashRow.getByText('Delete forever?')).toBeVisible();
  await expect(trashRow.getByRole('button', { name: 'Restore' })).toBeHidden();
  await trashRow.getByRole('button', { name: 'No' }).click();
  await expect(trashRow.getByText('Delete forever?')).toBeHidden();
  await expect(trashRow.getByRole('button', { name: 'Restore' })).toBeVisible();
  await expect(trashRow).toHaveCount(1);

  await confirmRowAction(trashRow, 'Delete forever');
  await expect(page).toHaveURL(/\/dashboard\/trash\?notice=purged$/);
  await expect(page.getByRole('status')).toHaveText('Result deleted forever.');
  await expect(page.getByText('Trash is empty.')).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
  const gone = await page.request.get(`/dashboard/history/${id}`);
  expect(gone.status()).toBe(404);

  await analyze(page, 'trash-second.jpg');
  await analyze(page, 'trash-third.jpg');
  await page.goto('/dashboard/history');
  const links = await historyLinks(page);
  expect(links).toHaveLength(2);
  for (const href of links) {
    const r = historyRow(page, href);
    await confirmRowAction(r, 'Delete');
    await expect(page).toHaveURL(/notice=trashed$/);
  }
  await expect(badge(page)).toHaveText('2');
  await page.goto('/dashboard/trash');
  await expect(trashRow).toHaveCount(2);

  await page.getByRole('button', { name: 'Empty trash' }).click();
  await expect(page.getByText("Empty trash? This can't be undone.")).toBeVisible();
  await page.locator('[data-page-head]').getByRole('button', { name: 'No' }).click();
  await expect(page.getByText("Empty trash? This can't be undone.")).toBeHidden();
  await expect(trashRow).toHaveCount(2);

  await page.getByRole('button', { name: 'Empty trash' }).click();
  await page.locator('[data-page-head]').getByRole('button', { name: 'Yes' }).click();
  await expect(page).toHaveURL(/\/dashboard\/trash\?notice=emptied$/);
  await expect(page.getByRole('status')).toHaveText('Trash emptied.');
  await expect(trashRow).toHaveCount(0);
  await expect(page.getByText('Trash is empty.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Empty trash' })).toHaveCount(0);
  await expect(badge(page)).toHaveCount(0);
  await page.goto('/dashboard/history');
  await expect(page.getByText('No results yet.')).toBeVisible();
});

test('on a phone (412×915) the Trash fits the screen: both row buttons are visible without sideways scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await analyze(page, 'trash-phone.jpg');
  await page.goto('/dashboard/history');
  const row = page.locator('[data-history-row]').first();
  await confirmRowAction(row, 'Delete');
  await expect(page).toHaveURL(/notice=trashed$/);

  await page.goto('/dashboard/trash');
  const first = page.locator('[data-trash-row]').first();
  await expect(first).toContainText(/Deleted forever on \d{4}-\d{2}-\d{2}/);
  const width = page.viewportSize().width;
  for (const name of ['Restore', 'Delete forever']) {
    const button = first.getByRole('button', { name });
    await expect(button).toBeVisible();
    await expect(button).toBeInViewport({ ratio: 1 });
    const box = await button.boundingBox();
    expect(box.x, `${name} left edge`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${name} right edge`).toBeLessThanOrEqual(width);
  }
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth, 'no sideways page scroll').toBeLessThanOrEqual(width);
  const table = page.getByRole('table').locator('xpath=..');
  const overflow = await table.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow, 'the table does not scroll sideways').toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Empty trash' }).click();
  await page.locator('[data-page-head]').getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByText('Trash is empty.')).toBeVisible();
});
