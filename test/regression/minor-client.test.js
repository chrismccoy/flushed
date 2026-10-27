import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAPTIONS } from '../../scripts/shared/screenshot-captions.js';
import { RESET_HOURS } from '../../domain/limits.js';
import { loadConfig } from '../../config/index.js';

test('#19 the Trash and reset-link captions keep their default wording', () => {
  assert.equal(
    CAPTIONS.trash.text,
    'Deleted results wait here for 30 days: restore one, delete it forever, or empty the whole Trash. The sidebar shows how many are inside.',
  );
  assert.equal(
    CAPTIONS['admin-reset-link-created'].text,
    'A one-time password reset link for a user, valid for 24 hours.',
  );
});

test('#19 the Trash and reset-link captions come from the retention default and RESET_HOURS', () => {
  const retentionDays = loadConfig({}).trash.retentionDays;
  assert.ok(CAPTIONS.trash.text.includes(`for ${retentionDays} days:`));
  assert.ok(CAPTIONS['admin-reset-link-created'].text.includes(`valid for ${RESET_HOURS} hours.`));
});

test('#19 the captions source hardcodes neither "30 days" nor "24 hours"', () => {
  const source = fs.readFileSync(new URL('../../scripts/shared/screenshot-captions.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\b30 days\b/);
  assert.doesNotMatch(source, /\b24 hours\b/);
  assert.match(source, /\$\{RESET_HOURS\} hours/);
});
