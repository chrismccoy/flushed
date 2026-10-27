import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const APP_PORT = Number(process.env.E2E_PORT) || 3300;
export const STUB_PORT = Number(process.env.E2E_STUB_PORT) || 3299;
export const STUB_URL = `http://127.0.0.1:${STUB_PORT}`;

export const PHONE_DEVICE = 'Pixel 7';

export const SCREENSHOT_PROJECTS = Object.freeze({ desktop: 'desktop', mobile: 'mobile' });

export const SETTINGS_ENC_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';

export const E2E_DIR_ENV = 'FLUSHED_E2E_DIR';

const E2E_DIR_PREFIX = 'flushed-e2e-';
const STALE_DIR_MS = 24 * 60 * 60 * 1000;

function removeStaleE2eDirs() {
  let names;
  try {
    names = fs.readdirSync(os.tmpdir());
  } catch {
    return;
  }
  for (const name of names) {
    const match = name.startsWith(E2E_DIR_PREFIX) && /^(\d+)-/.exec(name.slice(E2E_DIR_PREFIX.length));
    if (!match) continue;
    const dir = path.join(os.tmpdir(), name);
    try {
      if (isAlive(Number(match[1])) && Date.now() - fs.statSync(dir).mtimeMs <= STALE_DIR_MS) continue;
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2 });
    } catch {
    }
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code !== 'ESRCH';
  }
}

export function e2eDir() {
  if (!process.env[E2E_DIR_ENV]) {
    removeStaleE2eDirs();
    process.env[E2E_DIR_ENV] = fs.mkdtempSync(path.join(os.tmpdir(), `${E2E_DIR_PREFIX}${process.pid}-`));
  }
  return process.env[E2E_DIR_ENV];
}

export function e2eDbPath(dir) {
  return path.join(dir, 'e2e.sqlite');
}
