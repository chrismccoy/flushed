import {
  adminUserPath,
  createInvite,
  expect,
  fillLogin,
  inviteUser,
  signIn,
  signInAdmin,
  signOut,
  test,
  unique,
} from './support/fixtures.js';

test('an invited person registers, lands signed in with 0 credits and is told so', async ({ page, openPage }) => {
  await signInAdmin(page);
  const label = unique('invite');
  const { page: guest, account } = await inviteUser(page, openPage, { label, name: 'Invited Ivy' });

  await expect(guest.getByText('Signed in as Invited Ivy')).toBeAttached();
  await expect(guest.locator('[data-balance-label]')).toHaveText('0 credits');
  await expect(guest.locator('#no-credits')).toBeVisible();
  await expect(guest.locator('#no-credits')).toHaveText('You have no credits left. Ask the admin for more.');
  await expect(guest.locator('#analyze-button')).toBeDisabled();

  await page.goto('/admin/invites');
  await expect(page.getByRole('row').filter({ hasText: label })).toContainText('used');

  await page.goto('/admin/users');
  await expect(page.getByRole('row').filter({ hasText: account.email })).toContainText('Invited Ivy');
});

test('a used invite link is refused', async ({ page, openPage }) => {
  await signInAdmin(page);
  const { url } = await inviteUser(page, openPage);
  const stranger = await openPage();
  await stranger.goto(url);
  await expect(stranger.getByRole('button', { name: 'Create account' })).toHaveCount(0);
  await expect(stranger.getByText('Ask the admin for a new invite link.')).toBeVisible();
});

test('the admin grants 2 credits and the user sees 2', async ({ page, openPage }) => {
  await signInAdmin(page);
  const { page: guest, account } = await inviteUser(page, openPage, { name: 'Credit Carla' });
  await expect(guest.locator('[data-balance-label]')).toHaveText('0 credits');

  const userPath = await adminUserPath(page, account.email);
  await page.goto(userPath);
  await expect(page.locator('[data-balance]')).toHaveText('0');
  await page.getByLabel('Action').selectOption('grant');
  await page.getByLabel('Amount').fill('2');
  await page.getByLabel('Note (optional)').fill('welcome credits');
  await page.getByRole('button', { name: 'Apply' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Credits granted.' })).toBeVisible();
  await expect(page.locator('[data-balance]')).toHaveText('2');
  await expect(page.locator('[data-widget="ledger"]')).toContainText('welcome credits');

  await guest.reload();
  await expect(guest.locator('[data-balance-label]')).toHaveText('2 credits');
  await expect(guest.locator('#no-credits')).toBeHidden();
  await guest.goto('/dashboard');
  await expect(guest.locator('[data-balance-label]')).toHaveText('2 credits');
});

test('a reset link lets the user set a new password and sign in with it', async ({ page, openPage }) => {
  await signInAdmin(page);
  const { page: guest, account } = await inviteUser(page, openPage, { name: 'Reset Rita' });
  await signOut(guest);

  const userPath = await adminUserPath(page, account.email);
  await page.goto(userPath);
  await page.getByRole('button', { name: 'Generate reset link' }).click();
  const url = await page.getByLabel('One-time link').inputValue();
  expect(url).toMatch(/\/reset\/[A-Za-z0-9_-]+$/);

  const newPassword = 'a brand new password';
  const visitor = await openPage();
  await visitor.goto(url);
  await visitor.getByLabel('New password').fill(newPassword);
  await visitor.getByRole('button', { name: 'Set password' }).click();
  await expect(visitor).toHaveURL(/\/login\?reset=1$/);
  await expect(visitor.getByRole('status')).toHaveText('Password updated. Sign in with your new password.');

  await fillLogin(visitor, account);
  await expect(visitor.getByRole('alert')).toHaveText('Incorrect email or password.');

  await signIn(visitor, { email: account.email, password: newPassword });
  await expect(visitor.getByText('Signed in as Reset Rita')).toBeAttached();

  const again = await openPage();
  await again.goto(url);
  await expect(again.getByRole('button', { name: 'Set password' })).toHaveCount(0);
  await expect(again.getByText('Ask the admin for a new reset link.')).toBeVisible();
});

test('after leaving Invites and coming back, Copy puts a pending invite link on the clipboard', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signInAdmin(page);
  const label = unique('copy');
  const link = await createInvite(page, { label });

  await page.goto('/dashboard');
  await page.goto('/admin/invites');
  await expect(page.getByLabel('One-time link')).toHaveCount(0);
  const row = page.locator('tbody tr').filter({ hasText: label });
  await row.getByRole('button', { name: 'Copy' }).click();
  await expect(row.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await expect(row.getByRole('button', { name: 'Copy' })).toBeVisible({ timeout: 4000 });

  await row.getByRole('button', { name: 'Revoke' }).click();
  await expect(page.locator('tbody tr').filter({ hasText: label }).getByRole('button', { name: 'Copy' })).toHaveCount(
    0,
  );
});
