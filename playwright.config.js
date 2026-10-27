import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { PROJECT_ROOT } from './config/root.js';
import { ADMIN } from './test/e2e/support/accounts.js';
import {
  APP_PORT,
  E2E_DIR_ENV,
  PHONE_DEVICE,
  SETTINGS_ENC_KEY,
  STUB_PORT,
  STUB_URL,
  e2eDbPath,
  e2eDir,
} from './scripts/shared/e2e-env.js';

const E2E_DIR = e2eDir();

const baseURL = `http://127.0.0.1:${APP_PORT}`;

const HOST_VARS = [
  'PATH',
  'HOME',
  'SystemRoot',
  'ComSpec',
  'PATHEXT',
  'APPDATA',
  'LOCALAPPDATA',
  'USERPROFILE',
  'TEMP',
  'TMP',
];

const hostEnv = Object.fromEntries(
  HOST_VARS.filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]),
);

const appEnv = {
  ...hostEnv,
  FLUSHED_SKIP_ENV_FILE: '1',
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: String(APP_PORT),
  PUBLIC_URL: '',
  TRUST_PROXY: '',
  COOKIE_SECURE: 'false',
  SESSION_SECRET: 'e2e-session-secret-not-for-production-use-0123456789',
  SETTINGS_ENC_KEY,
  ADMIN_EMAIL: ADMIN.email,
  ADMIN_PASSWORD: ADMIN.password,
  ADMIN_NAME: ADMIN.name,
  [E2E_DIR_ENV]: E2E_DIR,
  DATABASE_PATH: e2eDbPath(E2E_DIR),
  OPENAI_API_KEY: 'sk-e2e-stub-key-not-real',
  OPENAI_BASE_URL: `${STUB_URL}/v1`,
  OPENAI_MODEL: '',
  OPENAI_REASONING_EFFORT: 'medium',
  OPENAI_TIMEOUT_MS: '20000',
  OPENAI_MAX_RETRIES: '1',
  MAX_UPLOAD_MB: '10',
  RATE_LIMIT_PUBLIC_FORM_MAX: '100000',
  RATE_LIMIT_ANALYZE_MAX: '100000',
  QUEUE_MAX_TOTAL: '20',
  QUEUE_MAX_PER_USER: '3',
  QUEUE_CONCURRENCY: '2',
};

export default defineConfig({
  testDir: path.join(PROJECT_ROOT, 'test', 'e2e'),
  testMatch: '**/*.spec.js',
  outputDir: path.join(PROJECT_ROOT, 'test-results'),
  globalTeardown: path.join(PROJECT_ROOT, 'test', 'e2e', 'global-teardown.js'),

  timeout: 45_000,
  expect: { timeout: 10_000 },

  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],

  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 10_000,
  },

  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', testMatch: '**/front.spec.js', use: { ...devices[PHONE_DEVICE] } },
  ],

  webServer: [
    {
      command: 'node test/e2e/stub-openai.js',
      url: `${STUB_URL}/__stub/health`,
      env: { ...hostEnv, E2E_STUB_PORT: String(STUB_PORT) },
      cwd: PROJECT_ROOT,
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: 'npm run build:css && node test/e2e/start-app.js',
      url: `${baseURL}/login`,
      env: appEnv,
      cwd: PROJECT_ROOT,
      reuseExistingServer: false,
      timeout: 90_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
