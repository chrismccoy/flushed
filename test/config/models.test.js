import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_EFFORTS,
  OPENAI_MODELS,
  DEFAULT_MODEL,
  REASONING_EFFORTS,
  RENAMED_MODELS,
  currentModel,
  resolveEffort,
} from '../../config/models.js';

test('resolveEffort keeps an allowed effort and falls back to medium otherwise', () => {
  assert.equal(resolveEffort('gpt-6.2-astra', 'none'), 'medium');
  assert.equal(resolveEffort('gpt-6.1-terra', 'none'), 'none');
  assert.equal(resolveEffort('gpt-6.2-sol', 'none'), 'medium');
  assert.equal(resolveEffort('gpt-6-luna', 'minimal'), 'medium');
  assert.equal(resolveEffort('gpt-6-luna', 'high'), 'high');
});

test('OPENAI_MODELS lists the four models in order and excludes gpt-5', () => {
  assert.deepEqual([...OPENAI_MODELS], ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.2-astra']);
  assert.equal(OPENAI_MODELS.includes('gpt-5'), false);
  assert.equal(DEFAULT_MODEL, 'gpt-6-luna');
  assert.equal(Object.isFrozen(OPENAI_MODELS), true);
});

test('REASONING_EFFORTS gives per-model allowed values', () => {
  assert.deepEqual([...REASONING_EFFORTS['gpt-6.1-terra']], ['none', 'low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual([...REASONING_EFFORTS['gpt-6-luna']], ['none', 'low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual([...REASONING_EFFORTS['gpt-6.2-sol']], ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual([...REASONING_EFFORTS['gpt-6.2-astra']], ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.equal(Object.isFrozen(REASONING_EFFORTS['gpt-6.2-astra']), true);
  assert.deepEqual(Object.keys(REASONING_EFFORTS), [...OPENAI_MODELS]);
});

test('resolveEffort ignores inherited object keys as model names', () => {
  assert.equal(resolveEffort('constructor', 'low'), 'medium');
});

test('ALL_EFFORTS is every effort any model allows, in order', () => {
  assert.deepEqual([...ALL_EFFORTS], ['none', 'low', 'medium', 'high', 'xhigh', 'max']);
  assert.ok(Object.isFrozen(ALL_EFFORTS));
  for (const efforts of Object.values(REASONING_EFFORTS)) {
    for (const effort of efforts) assert.ok(ALL_EFFORTS.includes(effort), effort);
  }
});

test('RENAMED_MODELS maps each retired id to an offered successor', () => {
  assert.deepEqual({ ...RENAMED_MODELS }, { 'gpt-6.1-sol': 'gpt-6.2-sol', 'gpt-6-astra': 'gpt-6.2-astra' });
  assert.ok(Object.isFrozen(RENAMED_MODELS));
  for (const [old, next] of Object.entries(RENAMED_MODELS)) {
    assert.equal(OPENAI_MODELS.includes(old), false, old);
    assert.ok(OPENAI_MODELS.includes(next), next);
  }
});

test('currentModel returns the successor of a retired id and any other name unchanged', () => {
  assert.equal(currentModel('gpt-6.1-sol'), 'gpt-6.2-sol');
  assert.equal(currentModel('gpt-6-astra'), 'gpt-6.2-astra');
  assert.equal(currentModel('gpt-6-luna'), 'gpt-6-luna');
  assert.equal(currentModel('gpt-4o'), 'gpt-4o');
  assert.equal(currentModel('constructor'), 'constructor');
  assert.equal(currentModel(undefined), undefined);
});
