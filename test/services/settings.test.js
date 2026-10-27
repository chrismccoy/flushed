import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from '../helpers/db.js';
import { createSettingsRepository } from '../../db/settings.repository.js';
import { createSettingsService } from '../../services/settings.service.js';
import { MAX_API_KEY_LENGTH } from '../../domain/limits.js';
import { OVERRIDE_SWITCHES, SETTING_KEYS } from '../../domain/settings.js';
import { decrypt } from '../../lib/secret-box.js';
import { ValidationError } from '../../lib/errors.js';
import { DEFAULT_MODEL } from '../../config/models.js';

const KEY = Buffer.alloc(32, 5);

function setup(encKey = KEY) {
  const db = freshDb();
  const settings = createSettingsRepository(db);
  return { service: createSettingsService({ db, settings, encKey }), settings };
}

const OFF = Object.fromEntries(OVERRIDE_SWITCHES.map((s) => [s.name, false]));

test('a fresh database has every switch off, no model and no key', () => {
  const { service } = setup();
  assert.deepEqual(service.current(), {
    switches: OFF,
    model: null,
    hasStoredKey: false,
    publicSharing: true,
    itemsPerPage: null,
  });
});

test('save stores switches, model and an encrypted key; remove clears the key', () => {
  const { service, settings } = setup();
  const switches = { ...OFF, override_model: true, override_api_key: true };
  service.save({ switches, model: DEFAULT_MODEL, apiKey: 'sk-new-ABCD' }, null);
  const now = service.current();
  assert.deepEqual(now, {
    switches,
    model: DEFAULT_MODEL,
    hasStoredKey: true,
    publicSharing: true,
    itemsPerPage: null,
  });
  const stored = settings.all()[SETTING_KEYS.openaiApiKeyEnc];
  assert.ok(!stored.includes('sk-new'), 'stored encrypted');
  assert.equal(decrypt(stored, KEY), 'sk-new-ABCD');

  service.save({ switches, model: DEFAULT_MODEL, removeKey: true }, null);
  assert.equal(service.current().hasStoredKey, false);
});

test('save refuses bad input and writes nothing', () => {
  const { service, settings } = setup();
  for (const [input, message] of [
    [{ switches: OFF, model: 'gpt-nope' }, /Choose a model/],
    [{ switches: OFF, model: DEFAULT_MODEL, apiKey: 'sk-x', removeKey: true }, /not both/],
    [{ switches: OFF, model: DEFAULT_MODEL, apiKey: 'k'.repeat(MAX_API_KEY_LENGTH + 1) }, /too long/],
  ]) {
    assert.throws(
      () => service.save(input, null),
      (e) => e instanceof ValidationError && message.test(e.message),
    );
  }
  assert.deepEqual(settings.all(), {});
  const noKey = setup(null);
  assert.throws(
    () => noKey.service.save({ switches: OFF, model: DEFAULT_MODEL, apiKey: 'sk-x' }, null),
    /SETTINGS_ENC_KEY/,
  );
});

test('public sharing is on when never saved, and follows saves', () => {
  const { service, settings } = setup();
  assert.equal(service.current().publicSharing, true);
  assert.equal(service.publicSharingOn(), true);
  service.save({ switches: OFF, model: DEFAULT_MODEL, publicSharing: false }, null);
  assert.equal(service.current().publicSharing, false);
  assert.equal(service.publicSharingOn(), false);
  assert.equal(settings.all()[SETTING_KEYS.publicSharing], false);
  service.save({ switches: OFF, model: DEFAULT_MODEL, publicSharing: true }, null);
  assert.equal(service.current().publicSharing, true);
  assert.equal(service.publicSharingOn(), true);
});

test('saving without publicSharing keeps the stored value', () => {
  const { service } = setup();
  service.save({ switches: OFF, model: DEFAULT_MODEL }, null);
  assert.equal(service.publicSharingOn(), true, 'never saved: stays on');
  service.save({ switches: OFF, model: DEFAULT_MODEL, publicSharing: false }, null);
  service.save({ switches: OFF, model: DEFAULT_MODEL }, null);
  assert.equal(service.publicSharingOn(), false, 'saved off: stays off');
  service.save({ switches: OFF, model: DEFAULT_MODEL, publicSharing: true }, null);
  service.save({ switches: OFF, model: DEFAULT_MODEL }, null);
  assert.equal(service.publicSharingOn(), true, 'saved on: stays on');
});

test('public sharing is not an override switch and leaves them untouched', () => {
  const { service } = setup();
  assert.ok(!OVERRIDE_SWITCHES.some((s) => s.name === SETTING_KEYS.publicSharing));
  const switches = { ...OFF, override_model: true };
  service.save({ switches, model: DEFAULT_MODEL, publicSharing: false }, null);
  assert.deepEqual(service.current().switches, switches);
});

test('items per page: saved as a whole number from 5 to 100; blank keeps nothing; out of range is refused', () => {
  const { service, settings } = setup();
  assert.equal(service.current().itemsPerPage, null);
  service.save({ switches: OFF, model: DEFAULT_MODEL, itemsPerPage: ' 40 ' }, null);
  assert.equal(service.current().itemsPerPage, 40);
  service.save({ switches: OFF, model: DEFAULT_MODEL, itemsPerPage: '' }, null);
  assert.equal(service.current().itemsPerPage, 40, 'a blank field keeps the stored number');
  for (const bad of ['4', '101', '2.5', 'ten', '-5']) {
    assert.throws(
      () => service.save({ switches: OFF, model: DEFAULT_MODEL, itemsPerPage: bad }, null),
      (error) => error instanceof ValidationError && error.publicMessage === 'Enter a number from 5 to 100.',
      bad,
    );
  }
  assert.equal(settings.get('items_per_page'), 40, 'refused saves write nothing');
});

test('turning the items-per-page switch on needs a number, typed now or saved before', () => {
  const { service, settings } = setup();
  const on = { ...OFF, override_items_per_page: true };
  assert.throws(
    () => service.save({ switches: on, model: DEFAULT_MODEL, itemsPerPage: '' }, null),
    /Enter a number from 5 to 100\./,
  );
  assert.equal(settings.get('override_items_per_page'), undefined, 'nothing written');
  service.save({ switches: on, model: DEFAULT_MODEL, itemsPerPage: '15' }, null);
  service.save({ switches: on, model: DEFAULT_MODEL, itemsPerPage: '' }, null);
  assert.equal(service.current().itemsPerPage, 15);
  assert.equal(settings.get('override_items_per_page'), true);
});

test('a saved retired model reads back as its successor, but saving a retired id is refused', () => {
  const { service, settings } = setup();
  settings.set(SETTING_KEYS.openaiModel, 'gpt-6-astra');
  assert.equal(service.current().model, 'gpt-6.2-astra');
  assert.throws(() => service.save({ switches: OFF, model: 'gpt-6-astra' }, null), ValidationError);
  assert.equal(settings.get(SETTING_KEYS.openaiModel), 'gpt-6-astra');
  service.save({ switches: OFF, model: 'gpt-6.2-astra' }, null);
  assert.equal(settings.get(SETTING_KEYS.openaiModel), 'gpt-6.2-astra');
});
