import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { freshDb } from '../helpers/db.js';
import { createSettingsRepository } from '../../db/settings.repository.js';
import { createVersionsRepository } from '../../db/versions.repository.js';
import { createVersionsService } from '../../services/versions.service.js';
import { createEffectiveConfigService } from '../../services/effective-config.service.js';
import { encrypt } from '../../lib/secret-box.js';
import { codeDefault } from '../../domain/blocks.js';
import { DEFAULT_SHARED_RULES } from '../../domain/prompt-defaults.js';
import { OVERRIDE_SWITCHES } from '../../domain/settings.js';
import { testConfig } from '../helpers/context.js';
import { silentLogger } from '../helpers/constants.js';
import { recordingLogger } from '../helpers/fixtures.js';

const ENC_KEY = randomBytes(32);
const SWITCHES = OVERRIDE_SWITCHES.map((s) => s.name);

function configWith({ openai = {}, encKey = null } = {}) {
  const base = testConfig({ OPENAI_API_KEY: 'sk-env-1111' });
  return { ...base, secretsKey: encKey, openai: { ...base.openai, ...openai } };
}

test('the seven override switches are the ones the settings page and the resolver know', () => {
  assert.deepEqual(SWITCHES, [
    'override_prompt_shared',
    'override_prompt_urine',
    'override_prompt_stool',
    'override_explanations',
    'override_api_key',
    'override_model',
    'override_items_per_page',
  ]);
});

function setup({
  env = {},
  encKey = ENC_KEY,
  config = configWith({ openai: env, encKey }),
  logger = silentLogger,
} = {}) {
  const db = freshDb();
  const settings = createSettingsRepository(db);
  const versions = createVersionsService({ versions: createVersionsRepository(db) });
  const ec = createEffectiveConfigService({ settings, versionsService: versions, config, logger });
  return { db, settings, versions, config, ec };
}

function seedAdmin(versions) {
  versions.save({ block: 'prompt_shared', body: 'ADMIN SHARED', message: 'm' });
  versions.save({ block: 'prompt_urine', body: 'ADMIN URINE', message: 'm' });
  versions.save({ block: 'prompt_stool', body: 'ADMIN STOOL', message: 'm' });
  const ex = structuredClone(codeDefault('explanations').body);
  ex.general_note = 'admin note';
  versions.save({ block: 'explanations', body: ex, message: 'm' });
}

test('every on/off combination of the seven switches', () => {
  for (let mask = 0; mask < 128; mask++) {
    const { settings, versions, ec } = setup({ env: { modelFromEnv: true, model: 'gpt-6.2-sol' } });
    seedAdmin(versions);
    settings.set('openai_api_key_enc', encrypt('sk-stored-9999', ENC_KEY));
    settings.set('openai_model', 'gpt-6.2-astra');
    settings.set('items_per_page', 40);
    const on = SWITCHES.map((_, i) => Boolean(mask & (1 << i)));
    SWITCHES.forEach((k, i) => settings.set(k, on[i]));

    for (const type of ['urine', 'stool']) {
      const r = ec.resolve(type);
      const label = `mask ${mask} ${type}`;
      assert.equal(r.shared.ref, on[0] ? 'admin:v1' : codeDefault('prompt_shared').ref, label);
      assert.equal(r.shared.body, on[0] ? 'ADMIN SHARED' : DEFAULT_SHARED_RULES, label);
      const sampleOn = type === 'urine' ? on[1] : on[2];
      assert.equal(r.sample.ref, sampleOn ? 'admin:v1' : codeDefault(`prompt_${type}`).ref, label);
      assert.equal(r.sample.body === `ADMIN ${type.toUpperCase()}`, sampleOn, label);
      assert.equal(r.explanations.ref, on[3] ? 'admin:v1' : 'code:explanations_v3', label);
      assert.equal(r.apiKeySource, on[4] ? 'settings' : 'env', label);
      assert.equal(r.apiKey, on[4] ? 'sk-stored-9999' : 'sk-env-1111', label);
      assert.equal(r.modelSource, on[5] ? 'settings' : 'env', label);
      assert.equal(r.model, on[5] ? 'gpt-6.2-astra' : 'gpt-6.2-sol', label);
      assert.deepEqual(ec.pageSize(), on[6] ? { value: 40, source: 'settings' } : { value: 25, source: 'env' }, label);
      assert.deepEqual(r.warnings, [], label);
    }
  }
});

test('switch on but no admin versions falls back to code refs', () => {
  const { settings, ec } = setup();
  for (const k of SWITCHES) settings.set(k, true);
  const r = ec.resolve('urine');
  assert.equal(r.shared.ref, 'code:shared_rules_v2');
  assert.equal(r.sample.ref, 'code:urine_color_v2');
  assert.equal(r.explanations.ref, 'code:explanations_v3');
  assert.equal(r.apiKeySource, 'env');
  assert.equal(r.modelSource, 'default');
  assert.equal(r.model, 'gpt-6-luna');
});

test('stored key encrypted with another key: env key plus warning', () => {
  const { settings, ec } = setup();
  settings.set('override_api_key', true);
  settings.set('openai_api_key_enc', encrypt('sk-stored-9999', randomBytes(32)));
  const r = ec.resolve('stool');
  assert.equal(r.apiKey, 'sk-env-1111');
  assert.equal(r.apiKeySource, 'env');
  assert.deepEqual(r.warnings, ['Stored API key could not be decrypted; using .env key.']);
});

test('no stored key and no env key: apiKey null', () => {
  const { ec } = setup({ env: { apiKey: '' } });
  const r = ec.resolve('urine');
  assert.equal(r.apiKey, null);
  assert.equal(r.apiKeySource, null);
});

test('undecryptable stored key and no env key: warning, apiKey null', () => {
  const { settings, ec } = setup({ env: { apiKey: '' } });
  settings.set('override_api_key', true);
  settings.set('openai_api_key_enc', encrypt('sk-x', randomBytes(32)));
  const r = ec.resolve('urine');
  assert.equal(r.apiKey, null);
  assert.deepEqual(r.warnings, ['Stored API key could not be decrypted; using .env key.']);
});

test('stored key but no SETTINGS_ENC_KEY counts as undecryptable', () => {
  const { settings, ec } = setup({ encKey: null });
  settings.set('override_api_key', true);
  settings.set('openai_api_key_enc', encrypt('sk-x', ENC_KEY));
  const r = ec.resolve('urine');
  assert.equal(r.apiKeySource, 'env');
  assert.equal(r.warnings.length, 1);
});

test('stored model no longer valid falls through with warning', () => {
  const { settings, ec } = setup({ env: { modelFromEnv: true, model: 'gpt-6.1-terra' } });
  settings.set('override_model', true);
  settings.set('openai_model', 'gpt-old');
  let r = ec.resolve('urine');
  assert.equal(r.model, 'gpt-6.1-terra');
  assert.equal(r.modelSource, 'env');
  assert.deepEqual(r.warnings, ['Saved model is no longer available; using gpt-6.1-terra.']);

  const d = setup();
  d.settings.set('override_model', true);
  d.settings.set('openai_model', 'gpt-old');
  r = d.ec.resolve('urine');
  assert.equal(r.modelSource, 'default');
  assert.deepEqual(r.warnings, ['Saved model is no longer available; using gpt-6-luna.']);
});

test('a saved retired model resolves to its successor with a warning to save Settings', () => {
  const { settings, ec } = setup({ env: { modelFromEnv: true, model: 'gpt-6.1-terra' } });
  settings.set('override_model', true);
  settings.set('openai_model', 'gpt-6.1-sol');
  const r = ec.resolve('urine');
  assert.equal(r.model, 'gpt-6.2-sol');
  assert.equal(r.modelSource, 'settings');
  assert.deepEqual(r.warnings, ['Saved model gpt-6.1-sol was renamed to gpt-6.2-sol; save Settings to update it.']);
  assert.deepEqual(ec.status().model, { source: 'settings', value: 'gpt-6.2-sol' });
  assert.deepEqual(ec.status().warnings, r.warnings);

  settings.set('override_model', false);
  assert.deepEqual(ec.resolve('urine').warnings, [], 'no warning while the switch is off');
});

test('effort is validated against the resolved model', () => {
  const { settings, ec } = setup({ env: { effort: 'none' } });
  assert.equal(ec.resolve('urine').effort, 'none');
  settings.set('override_model', true);
  settings.set('openai_model', 'gpt-6.2-astra');
  assert.equal(ec.resolve('urine').effort, 'medium');
});

test('status summarises sources and never exposes the key', () => {
  const { settings, versions, ec } = setup();
  versions.save({ block: 'prompt_urine', body: 'ADMIN URINE', message: 'm' });
  settings.set('override_prompt_urine', true);
  settings.set('override_api_key', true);
  settings.set('openai_api_key_enc', encrypt('sk-stored-9999', ENC_KEY));
  const s = ec.status();
  assert.deepEqual(s.prompt_urine, { source: 'admin', ref: 'admin:v1' });
  assert.deepEqual(s.prompt_stool, { source: 'code', ref: 'code:stool_color_v2' });
  assert.deepEqual(s.prompt_shared, { source: 'code', ref: 'code:shared_rules_v2' });
  assert.deepEqual(s.explanations, { source: 'code', ref: 'code:explanations_v3' });
  assert.deepEqual(s.apiKey, { source: 'settings', last4: '9999' });
  assert.deepEqual(s.model, { source: 'default', value: 'gpt-6-luna' });
  assert.deepEqual(s.warnings, []);
  assert.ok(!JSON.stringify(s).includes('sk-stored'));
});

test('status with no key at all', () => {
  const { ec } = setup({ env: { apiKey: '' } });
  assert.deepEqual(ec.status().apiKey, { source: null, last4: null });
});

test('an effort the model refuses falls back to medium with one warning per instance and pair', () => {
  const { logger, warn: warnings } = recordingLogger();
  const { settings, versions, config, ec } = setup({
    config: configWith({ openai: { apiKey: 'sk-1', model: 'gpt-6.2-astra', modelFromEnv: true, effort: 'none' } }),
    logger,
  });
  assert.equal(ec.resolve('urine').effort, 'medium');
  assert.equal(ec.resolve('stool').effort, 'medium');
  assert.equal(warnings.length, 1);
  assert.deepEqual(warnings[0][1], { model: 'gpt-6.2-astra', requested: 'none', used: 'medium' });
  const fresh = createEffectiveConfigService({ settings, versionsService: versions, config, logger });
  fresh.resolve('urine');
  assert.equal(warnings.length, 2, 'a new instance (a new process or test) warns again');
  const quiet = createEffectiveConfigService({ settings, versionsService: versions, config });
  assert.equal(quiet.resolve('urine').effort, 'medium', 'works without a logger');
});

test('items per page: ITEMS_PER_PAGE unless the switch is on with a valid saved number', () => {
  const { settings, ec } = setup({ config: { ...configWith(), itemsPerPage: 30 } });
  assert.deepEqual(ec.pageSize(), { value: 30, source: 'env' });
  settings.set('items_per_page', 60);
  assert.deepEqual(ec.pageSize(), { value: 30, source: 'env' }, 'saved but switch off');
  settings.set('override_items_per_page', true);
  assert.deepEqual(ec.pageSize(), { value: 60, source: 'settings' });
  settings.set('items_per_page', 500);
  assert.deepEqual(ec.pageSize(), { value: 30, source: 'env' }, 'an out-of-range stored value is ignored');
  assert.deepEqual(ec.status().pageSize, { value: 30, source: 'env' });
});

test('resolve reads only the blocks one analysis needs, and status reads the settings once', () => {
  const latestCalls = [];
  let allCalls = 0;
  const values = Object.fromEntries(SWITCHES.map((name) => [name, true]));
  const ec = createEffectiveConfigService({
    settings: {
      all: () => {
        allCalls += 1;
        return values;
      },
    },
    versionsService: {
      latest: (block) => {
        latestCalls.push(block);
        return null;
      },
    },
    config: configWith(),
    logger: silentLogger,
  });
  ec.resolve('urine');
  assert.deepEqual(latestCalls.sort(), ['explanations', 'prompt_shared', 'prompt_urine']);
  assert.equal(allCalls, 1, 'resolve reads the settings once');
  allCalls = 0;
  const status = ec.status();
  assert.equal(allCalls, 1, 'status reads the settings once, page size included');
  assert.deepEqual(status.pageSize, { value: configWith().itemsPerPage, source: 'env' });
});
