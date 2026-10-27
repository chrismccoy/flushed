import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { capturedOn } from '../../scripts/build-screenshot-gallery.js';

function writeManifest(dir, project, manifest, mtime) {
  const file = path.join(dir, project, 'manifest.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(manifest));
  if (mtime) fs.utimesSync(file, mtime, mtime);
}

test('capturedOn uses the newest capturedAt and falls back to the file date without one', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flushed-gallery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  writeManifest(
    dir,
    'desktop',
    { project: 'desktop', capturedAt: '2026-03-04T10:00:00.000Z', shots: [] },
    new Date('2026-09-09T00:00:00Z'),
  );
  assert.equal(capturedOn(dir), '2026-03-04', 'capturedAt wins over the file date');

  writeManifest(dir, 'mobile', { project: 'mobile', shots: [] }, new Date('2026-05-06T12:00:00Z'));
  assert.equal(capturedOn(dir), '2026-05-06', 'a manifest without capturedAt counts with its file date');

  writeManifest(dir, 'mobile', { project: 'mobile', capturedAt: '2026-03-05T08:00:00.000Z', shots: [] });
  assert.equal(capturedOn(dir), '2026-03-05');
});
