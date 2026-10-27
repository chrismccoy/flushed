import { ADMIN, USERS, expect, fillLogin, signIn, signInAdmin, signOut, test } from './support/fixtures.js';

test.describe('sign in', () => {
  test('the .env admin signs in and sees the admin area', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Flushed' })).toBeVisible();
    await fillLogin(page, ADMIN);

    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-admin-pill]').filter({ hasText: 'Admin' }).first()).toBeVisible();
    await expect(page.getByText('no credits used')).toHaveCount(0);

    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).first(),
    ).toBeAttached();
  });

  test('a wrong password shows the generic error and stays on the login page', async ({ page }) => {
    await page.goto('/login');
    await fillLogin(page, { email: ADMIN.email, password: 'not the right password' });

    await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('Email')).toHaveValue(ADMIN.email);
  });

  test('an anonymous visitor is sent to the login page and returned afterwards', async ({ page }) => {
    await page.goto('/dashboard/history');
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard%2Fhistory$/);
    await fillLogin(page, USERS.plain);
    await expect(page).toHaveURL(/\/dashboard\/history$/);
  });
});

test.describe('sign out', () => {
  test('logging out from the front page ends the session', async ({ page }) => {
    await signInAdmin(page);
    await signOut(page);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/);
  });

  test('logging out from the dashboard ends the session', async ({ page }) => {
    await signIn(page, USERS.plain);
    await page.goto('/dashboard');
    await signOut(page);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });
});

test('a non-admin gets the ordinary 404 on /admin pages', async ({ page }) => {
  await signIn(page, USERS.plain);
  for (const path of ['/admin', '/admin/users', '/admin/settings']) {
    const response = await page.goto(path);
    expect(response.status(), path).toBe(404);
    await expect(page.getByText('Page not found.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  }
  await expect(page.getByRole('navigation', { name: 'Main' }).first().getByRole('link', { name: 'Users' })).toHaveCount(
    0,
  );
});
