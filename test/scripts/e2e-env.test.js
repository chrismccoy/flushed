import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { E2E_DIR_ENV, e2eDbPath, e2eDir } from '../../scripts/shared/e2e-env.js';
import globalTeardown from '../e2e/global-teardown.js';

const savedEnv = process.env[E2E_DIR_ENV];

afterEach(() => {
  if (savedEnv === undefined) delete process.env[E2E_DIR_ENV];
  else process.env[E2E_DIR_ENV] = savedEnv;
});

test('e2eDir returns FLUSHED_E2E_DIR when it is set, without creating anything', () => {
  const dir = path.join(os.tmpdir(), 'flushed-e2e-test-not-created');
  process.env[E2E_DIR_ENV] = dir;
  assert.equal(e2eDir(), dir);
  assert.equal(fs.existsSync(dir), false);
});

test('e2eDir creates a fresh temp directory once and records it in FLUSHED_E2E_DIR', () => {
  delete process.env[E2E_DIR_ENV];
  const dir = e2eDir();
  try {
    assert.equal(path.dirname(dir), os.tmpdir());
    assert.ok(path.basename(dir).startsWith(`flushed-e2e-${process.pid}-`));
    assert.ok(fs.statSync(dir).isDirectory());
    assert.equal(process.env[E2E_DIR_ENV], dir);
    assert.equal(e2eDir(), dir, 'second call reuses the same directory');
    assert.equal(e2eDbPath(dir), path.join(dir, 'e2e.sqlite'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('e2eDir clears directories of exited processes and keeps those of live ones', () => {
  const exitedPid = spawnSync(process.execPath, ['-e', '']).pid;
  const stale = fs.mkdtempSync(path.join(os.tmpdir(), `flushed-e2e-${exitedPid}-`));
  const live = fs.mkdtempSync(path.join(os.tmpdir(), `flushed-e2e-${process.pid}-`));
  delete process.env[E2E_DIR_ENV];
  const dir = e2eDir();
  try {
    assert.equal(fs.existsSync(stale), false);
    assert.equal(fs.existsSync(live), true);
  } finally {
    for (const d of [stale, live, dir]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('global teardown removes the directory in FLUSHED_E2E_DIR and ignores an unset one', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `flushed-e2e-${process.pid}-`));
  fs.writeFileSync(path.join(dir, 'e2e.sqlite'), '');
  process.env[E2E_DIR_ENV] = dir;
  await globalTeardown();
  assert.equal(fs.existsSync(dir), false);
  delete process.env[E2E_DIR_ENV];
  await globalTeardown();
});
