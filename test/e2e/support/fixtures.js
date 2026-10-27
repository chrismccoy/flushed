import { test as base, expect } from '@playwright/test';
import { ADMIN } from './accounts.js';
import { STUB_URL } from '../../../scripts/shared/e2e-env.js';
import { PATHS } from '../../../config/paths.js';

export { expect };
export { ADMIN, USERS } from './accounts.js';
export { STUB_URL } from '../../../scripts/shared/e2e-env.js';

const CONTEXT_OPTION_KEYS = [
  'acceptDownloads',
  'baseURL',
  'bypassCSP',
  'colorScheme',
  'contrast',
  'deviceScaleFactor',
  'extraHTTPHeaders',
  'forcedColors',
  'geolocation',
  'hasTouch',
  'httpCredentials',
  'ignoreHTTPSErrors',
  'isMobile',
  'javaScriptEnabled',
  'locale',
  'offline',
  'permissions',
  'proxy',
  'reducedMotion',
  'screen',
  'serviceWorkers',
  'storageState',
  'timezoneId',
  'userAgent',
  'viewport',
];

const CSP_MARK = '[e2e] CSP violation:';

function isOwnDocument4xx(text, url, pageUrl) {
  return /^Failed to load resource: the server responded with a status of 4\d\d/.test(text) && url === pageUrl;
}

class Guard {
  constructor() {
    this.problems = [];
    this.allowed = [];
  }

  allow(pattern) {
    this.allowed.push(pattern);
  }

  record(text) {
    if (this.allowed.some((pattern) => pattern.test(text))) return;
    this.problems.push(text);
  }

  async watch(page) {
    await page.addInitScript((mark) => {
      document.addEventListener('securitypolicyviolation', (event) => {
        console.error(`${mark} ${event.violatedDirective} blocked ${event.blockedURI || '(inline)'}`);
      });
    }, CSP_MARK);
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      if (isOwnDocument4xx(msg.text(), msg.location()?.url, page.url())) return;
      const where = msg.location()?.url ? ` (${msg.location().url})` : '';
      this.record(`console error: ${msg.text()}${where}`);
    });
    page.on('pageerror', (error) => this.record(`page error: ${error.message}`));
    return page;
  }
}

export const test = base.extend({
  guard: [
    async ({}, use) => {
      const guard = new Guard();
      await use(guard);
      expect(guard.problems, 'browser console errors, page errors or CSP violations').toEqual([]);
    },
    { auto: true },
  ],

  page: async ({ page, guard }, use) => {
    await guard.watch(page);
    await use(page);
  },

  openPage: async ({ browser, guard }, use, testInfo) => {
    const contexts = [];
    const { use: projectUse } = testInfo.project;
    const options = {
      ...projectUse.contextOptions,
      ...Object.fromEntries(
        CONTEXT_OPTION_KEYS.filter((key) => key in projectUse).map((key) => [key, projectUse[key]]),
      ),
    };
    await use(async () => {
      const context = await browser.newContext(options);
      contexts.push(context);
      return guard.watch(await context.newPage());
    });
    for (const context of contexts) await context.close();
  },
});

export function unique(prefix = 'e2e') {
  return `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export async function signIn(page, credentials) {
  await page.goto(PATHS.login);
  await fillLogin(page, credentials);
  await expect(page).not.toHaveURL(new RegExp(PATHS.login));
}

export async function fillLogin(page, { email, password }) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

export const signInAdmin = (page) => signIn(page, ADMIN);

export async function signOut(page) {
  await page.getByRole('button', { name: 'Log out' }).first().click();
  await expect(page).toHaveURL(new RegExp(`${PATHS.login}$`));
}

export async function inviteUser(adminPage, openPage, { label = unique('invite'), name = 'Invited Person' } = {}) {
  const url = await createInvite(adminPage, { label });

  const account = { name, email: `${unique('user')}@e2e.test`, password: 'invited user password' };
  const page = await openPage();
  await page.goto(url);
  await page.getByLabel('Your name').fill(account.name);
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/$/);
  return { page, account, url, label };
}

export async function createInvite(adminPage, { role = 'user', label } = {}) {
  await adminPage.goto(PATHS.admin.invites);
  await adminPage.getByLabel('Role').selectOption(role);
  if (label !== undefined) await adminPage.getByLabel('Label (optional)').fill(label);
  await adminPage.getByRole('button', { name: 'Create invite' }).click();
  const url = await adminPage.getByLabel('One-time link').inputValue();
  expect(url).toMatch(new RegExp(`${PATHS.invite}/[A-Za-z0-9_-]+$`));
  return url;
}

export async function adminUserPath(adminPage, email) {
  await adminPage.goto(PATHS.admin.users);
  const row = adminPage.getByRole('row').filter({ hasText: email });
  const href = await row.getByRole('link', { name: 'Manage' }).getAttribute('href');
  expect(href).toMatch(new RegExp(`^${PATHS.admin.users}/\\d+$`));
  return href;
}

export async function stubNext(request, plan) {
  const response = await request.post(`${STUB_URL}/__stub/next`, { data: plan });
  expect(response.ok()).toBeTruthy();
}

export async function stubReset(request) {
  const response = await request.post(`${STUB_URL}/__stub/reset`);
  expect(response.ok()).toBeTruthy();
}

export async function stubRequests(request) {
  const response = await request.get(`${STUB_URL}/__stub/requests`);
  expect(response.ok()).toBeTruthy();
  return response.json();
}

export async function setSwitches(adminPage, on = [], { others = {} } = {}) {
  await adminPage.goto(PATHS.admin.settings);
  if (on) {
    const boxes = adminPage.locator('input[type="checkbox"][name^="override_"]');
    const count = await boxes.count();
    for (let i = 0; i < count; i += 1) {
      const box = boxes.nth(i);
      const title = await box.getAttribute('aria-label');
      await box.setChecked(on.includes(title), { force: true });
    }
  }
  for (const [title, state] of Object.entries(others)) {
    await adminPage.getByRole('checkbox', { name: title }).setChecked(state, { force: true });
  }
  await adminPage.getByRole('button', { name: 'Save settings' }).click();
  await expect(adminPage.getByRole('status').filter({ hasText: 'Settings saved.' })).toBeVisible();
}

export function historyRow(page, href) {
  return page.locator('[data-history-row]').filter({ has: page.locator(`a[href="${href}"]`) });
}

export async function analyzePhoto(page, file, { sampleType } = {}) {
  if (sampleType) await page.getByRole('button', { name: sampleType }).click();
  await page.locator('#image-input').setInputFiles(file);
  await page.locator('#analyze-button').click();
  await expect(resultField(page, 'label')).toBeVisible({ timeout: 20_000 });
}

export function resultField(page, name) {
  return page.locator('#result-slot').locator(`[data-field="${name}"]`);
}

export async function balance(page) {
  const text = (await page.locator('[data-balance-label]').first().textContent()).trim();
  const match = /^(\d+) credits?$/.exec(text);
  expect(match, `balance pill text: ${text}`).not.toBeNull();
  return Number(match[1]);
}

export async function dropFile(page, { name, mimeType, buffer }) {
  const dataTransfer = await page.evaluateHandle(
    ({ base64, fileName, type }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], fileName, { type }));
      return transfer;
    },
    { base64: buffer.toString('base64'), fileName: name, type: mimeType },
  );
  await page.locator('#drop-zone').dispatchEvent('dragenter', { dataTransfer });
  await page.locator('#drop-zone').dispatchEvent('drop', { dataTransfer });
}

export async function confirmRowAction(row, button, { question } = {}) {
  await row.getByRole('button', { name: button, exact: true }).click();
  if (question) await expect(row.getByText(question)).toBeVisible();
  await row.getByRole('button', { name: 'Yes' }).click();
}

export async function saveReview(adminPage, { label, correct = true, note }) {
  await adminPage.getByLabel('Reference label').selectOption(label);
  await adminPage.getByRole('radio', { name: correct ? 'Correct' : 'Incorrect', exact: true }).check();
  await adminPage.getByLabel('Note').fill(note);
  await adminPage.getByRole('button', { name: 'Save review' }).click();
  await expect(adminPage).toHaveURL(/\?notice=reviewed$/);
}

export async function editPrompt(adminPage, { append, message }) {
  const textarea = adminPage.getByLabel('Instructions');
  const original = await textarea.inputValue();
  await textarea.fill(`${original.replace(/\n+$/, '')}\n${append}\n`);
  await adminPage.getByLabel('Commit message').fill(message);
  await adminPage.getByRole('button', { name: 'Save new version' }).click();
  await expect(adminPage).toHaveURL(/\?notice=saved$/);
  return original;
}
