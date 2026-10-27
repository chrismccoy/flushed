import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deepFreeze } from '../../lib/deep-freeze.js';
import { CATEGORIES, CLARITY_OPTIONS, COLOR_INTENSITIES, SAMPLE_TYPES } from '../../domain/categories.js';
import { BLOCKS, CODE_VERSIONS } from '../../domain/blocks.js';
import { DEFAULT_EXPLANATIONS } from '../../domain/explanation-defaults.js';
import { DEFAULT_SAMPLE_PROMPTS } from '../../domain/prompt-defaults.js';
import { NAV_GROUPS } from '../../config/navigation.js';

test('deepFreeze freezes nested objects and arrays but leaves Buffers alone', () => {
  const key = Buffer.alloc(32, 1);
  const value = deepFreeze({ a: { b: [1, { c: 2 }] }, key });
  assert.ok(Object.isFrozen(value.a.b[1]));
  assert.ok(!Object.isFrozen(key));
  assert.throws(() => {
    'use strict';
    value.a.b.push(3);
  }, TypeError);
});

test('shared vocabulary, defaults and navigation cannot be changed by any module', () => {
  for (const [name, constant] of Object.entries({
    SAMPLE_TYPES,
    CATEGORIES,
    CODE_VERSIONS,
    COLOR_INTENSITIES,
    CLARITY_OPTIONS,
    BLOCKS,
    DEFAULT_EXPLANATIONS,
    DEFAULT_SAMPLE_PROMPTS,
    NAV_GROUPS,
  })) {
    assert.ok(Object.isFrozen(constant), `${name} is frozen`);
  }
  assert.ok(Object.isFrozen(CATEGORIES.urine));
  assert.ok(Object.isFrozen(DEFAULT_EXPLANATIONS.stool.other));
  assert.ok(Object.isFrozen(NAV_GROUPS[0].links[0]));
  assert.throws(() => CATEGORIES.urine.push('x'), TypeError);
});
