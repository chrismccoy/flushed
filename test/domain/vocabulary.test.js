import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, USER, ROLES, ROLE_LABELS, isAdmin, isRole } from '../../domain/roles.js';
import {
  CATEGORIES,
  CLARITY_TITLES,
  DEFAULT_SAMPLE_TYPE,
  SAMPLE_TYPES,
  SAMPLE_TYPES_TEXT,
  assertSampleType,
  categoriesFor,
  isSampleType,
  sampleTypeOr,
} from '../../domain/categories.js';
import { validateReview } from '../../domain/review.js';
import { metricsFor } from '../../domain/evaluation.js';
import { getHealthTips } from '../../domain/health-tips.js';
import { buildJsonSchema, buildResultSchema } from '../../domain/result-schema.js';
import { BLOCKS, sampleBlock } from '../../domain/blocks.js';
import { OVERRIDE_SWITCHES, publicSharingOn, storedItemsPerPage, storedModel } from '../../domain/settings.js';
import { OPENAI_MODELS } from '../../config/models.js';
import { CREDITS_PER_ANALYSIS, LEDGER_REASON, canAfford } from '../../domain/credits.js';

test('roles: the two roles, isRole and isAdmin', () => {
  assert.deepEqual(ROLES, [USER, ADMIN]);
  assert.ok(isRole('user') && isRole('admin'));
  for (const bad of ['root', '', null, undefined, 'Admin']) assert.equal(isRole(bad), false, String(bad));
  assert.equal(isAdmin({ role: 'admin' }), true);
  assert.equal(isAdmin({ role: 'user' }), false);
  assert.equal(isAdmin(null), false);
});

test('DEFAULT_SAMPLE_TYPE is the first sample type', () => {
  assert.equal(DEFAULT_SAMPLE_TYPE, SAMPLE_TYPES[0]);
  assert.equal(DEFAULT_SAMPLE_TYPE, 'urine');
});

test('assertSampleType passes a known sample type through and throws for anything else', () => {
  for (const type of SAMPLE_TYPES) assert.equal(assertSampleType(type), type);
  assert.throws(() => assertSampleType('blood'), /^Error: Unsupported sample type: blood$/);
  assert.throws(() => assertSampleType(undefined), /Unsupported sample type/);
  assert.throws(() => buildResultSchema('blood'), /Unsupported sample type: blood/);
  assert.throws(() => buildJsonSchema('blood'), /Unsupported sample type: blood/);
});

test('sampleTypeOr keeps a known sample type and falls back otherwise', () => {
  assert.equal(sampleTypeOr('stool'), 'stool');
  assert.equal(sampleTypeOr('blood'), null);
  assert.equal(sampleTypeOr(undefined, 'urine'), 'urine');
  assert.equal(sampleTypeOr(['urine'], 'stool'), 'stool');
});

const INHERITED = ['constructor', 'toString', '__proto__', 'hasOwnProperty'];

test('isSampleType and categoriesFor: own sample types only, [] for anything else', () => {
  for (const type of SAMPLE_TYPES) {
    assert.equal(isSampleType(type), true);
    assert.equal(categoriesFor(type), CATEGORIES[type]);
  }
  for (const bad of [...INHERITED, 'blood', '', null, undefined, ['urine']]) {
    assert.equal(isSampleType(bad), false, String(bad));
    assert.deepEqual(categoriesFor(bad), [], String(bad));
    assert.throws(() => assertSampleType(bad), /Unsupported sample type/);
  }
});

test('review, evaluation and health tips treat inherited keys as unknown sample types', () => {
  for (const key of INHERITED) {
    assert.throws(
      () => validateReview(key, { reference_label: 'brown' }),
      { name: 'ValidationError', message: "That label isn't valid for this sample type." },
      key,
    );
    assert.throws(() => metricsFor(key, []), /No labels for sample type/, key);
    assert.throws(() => getHealthTips(key, 'brown'), /Unsupported sample type for health tips/, key);
  }
});

test('every sample type has a clarity title', () => {
  for (const type of SAMPLE_TYPES) assert.ok(CLARITY_TITLES[type], type);
});

test('blocks and switches are derived from the sample types (pinned to the current list)', () => {
  assert.deepEqual(BLOCKS, ['prompt_shared', 'prompt_urine', 'prompt_stool', 'explanations']);
  assert.equal(sampleBlock('urine'), 'prompt_urine');
  assert.deepEqual(
    OVERRIDE_SWITCHES.map((s) => [s.name, s.title]),
    [
      ['override_prompt_shared', 'Use edited shared rules'],
      ['override_prompt_urine', 'Use edited urine prompt'],
      ['override_prompt_stool', 'Use edited stool prompt'],
      ['override_explanations', 'Use edited explanations'],
      ['override_api_key', 'Use stored API key'],
      ['override_model', 'Use selected model'],
      ['override_items_per_page', 'Use custom items per page'],
    ],
  );
});

test('every role has a label, and the sample types read as running text', () => {
  assert.deepEqual(
    ROLES.map((role) => ROLE_LABELS[role]),
    ['User', 'Admin'],
  );
  assert.equal(SAMPLE_TYPES_TEXT, 'urine or stool');
});

test('ledger reasons are the four the credit_ledger CHECK allows; canAfford compares with the price', () => {
  assert.deepEqual(LEDGER_REASON, {
    grant: 'admin_grant',
    remove: 'admin_remove',
    reserve: 'reserve',
    refund: 'refund',
  });
  assert.ok(Object.isFrozen(LEDGER_REASON));
  assert.equal(canAfford(CREDITS_PER_ANALYSIS), true);
  assert.equal(canAfford(CREDITS_PER_ANALYSIS + 5), true);
  assert.equal(canAfford(CREDITS_PER_ANALYSIS - 1), false);
  assert.equal(canAfford(0), false);
});

test('the stored-setting readers keep only values that still count', () => {
  assert.equal(storedModel({ openai_model: OPENAI_MODELS[0] }, OPENAI_MODELS), OPENAI_MODELS[0]);
  assert.equal(storedModel({ openai_model: 'gone-model' }, OPENAI_MODELS), null);
  assert.equal(storedModel({}, OPENAI_MODELS), null);
  assert.equal(storedModel({ openai_model: 'gpt-6-astra' }, OPENAI_MODELS), 'gpt-6.2-astra');
  assert.equal(storedModel({ openai_model: 'gpt-6.1-sol' }, OPENAI_MODELS), 'gpt-6.2-sol');
  assert.equal(storedItemsPerPage({ items_per_page: 40 }), 40);
  assert.equal(storedItemsPerPage({ items_per_page: 4 }), null);
  assert.equal(storedItemsPerPage({}), null);
  assert.equal(publicSharingOn({}), true);
  assert.equal(publicSharingOn({ public_sharing: true }), true);
  assert.equal(publicSharingOn({ public_sharing: false }), false);
});
