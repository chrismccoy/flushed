import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEGACY_DEFAULT_NOTE, toResultView, visibleGeneralNote } from '../../domain/result-view.js';
import { DEFAULT_EXPLANATIONS } from '../../domain/explanation-defaults.js';
import { FIXED_DISCLAIMER } from '../../domain/explanations.js';
import { SWATCH_CAPTION } from '../../domain/swatches.js';
import { SAMPLE_TYPES } from '../../domain/categories.js';

const row = (general_note) => ({
  id: 1,
  sample_type: 'urine',
  classification: 'pale_yellow',
  possible_explanations: { items: ['a'], general_note },
  shared_ref: 's',
  sample_ref: 'u',
  explanations_ref: 'e',
});

test('the explanations_v1 default note is hidden; the fixed disclaimer is always present', () => {
  const view = toResultView(row(LEGACY_DEFAULT_NOTE));
  assert.equal(view.explanations.general_note, '');
  assert.equal(view.explanations.disclaimer, FIXED_DISCLAIMER);
  assert.deepEqual(view.explanations.items, ['a']);
  assert.equal(toResultView(row(`  ${LEGACY_DEFAULT_NOTE}\n`)).explanations.general_note, '');
});

test('an empty or missing general note stays empty', () => {
  assert.equal(toResultView(row('')).explanations.general_note, '');
  assert.equal(toResultView(row(undefined)).explanations.general_note, '');
  assert.equal(toResultView({ ...row(''), possible_explanations: null }).explanations.general_note, '');
  assert.equal(visibleGeneralNote('   '), '');
});

test('an admin-edited general note is shown alongside the disclaimer', () => {
  const view = toResultView(row('Ask your pharmacist about vitamins.'));
  assert.equal(view.explanations.general_note, 'Ask your pharmacist about vitamins.');
  assert.equal(view.explanations.disclaimer, FIXED_DISCLAIMER);
});

test('tiles list the four rated fields in card order with the sample type clarity title', () => {
  const values = { confidence: 'high', image_quality: 'good', color_intensity: 'mild', clarity: 'transparent' };
  assert.deepEqual(toResultView({ ...row(''), ...values }).tiles, [
    { field: 'confidence', title: 'Visual confidence', value: 'high' },
    { field: 'image_quality', title: 'Image quality', value: 'good' },
    { field: 'color_intensity', title: 'Apparent color intensity', value: 'mild' },
    { field: 'clarity', title: 'Liquid clarity', value: 'transparent', titleField: 'clarity_title' },
  ]);
  const stool = toResultView({ ...row(''), sample_type: 'stool', clarity: 'surface_uniform' });
  assert.equal(stool.tiles.at(-1).title, 'Surface appearance');
});

test('the stored row is not changed', () => {
  const r = row(LEGACY_DEFAULT_NOTE);
  toResultView(r);
  assert.equal(r.possible_explanations.general_note, LEGACY_DEFAULT_NOTE);
});

test('the current code default has no general note (the disclaimer covers it)', () => {
  assert.equal(DEFAULT_EXPLANATIONS.general_note, '');
});

test('result-facing default text says image, never photo or photograph', () => {
  const PHOTO = /\bphoto(graph)?s?\b/i;
  for (const type of SAMPLE_TYPES) {
    for (const items of Object.values(DEFAULT_EXPLANATIONS[type])) {
      for (const text of items) assert.doesNotMatch(text, PHOTO);
    }
  }
  assert.doesNotMatch(FIXED_DISCLAIMER, PHOTO);
  assert.doesNotMatch(SWATCH_CAPTION, PHOTO);
});

test('health is the stored snapshot plus its urgency pill and care class, null for rows saved before it', () => {
  const snapshot = { version: 'health_tips_v1', urgency: 'routine', title: 'T', tips: ['a'], sources: [] };
  const stored = structuredClone(snapshot);
  assert.deepEqual(toResultView({ ...row(''), health_tips: snapshot }).health, {
    ...snapshot,
    pill: { text: 'General guidance', cls: 'urgency-pill-routine' },
    careClass: 'notice-ok',
  });
  assert.deepEqual(snapshot, stored, 'the stored snapshot is not changed');
  const none = toResultView({ ...row(''), health_tips: { ...snapshot, urgency: 'not_applicable' } }).health;
  assert.equal(none.pill, null);
  assert.equal(none.careClass, 'notice-neutral');
  assert.equal(toResultView({ ...row(''), health_tips: null }).health, null);
  assert.equal(toResultView(row('')).health, null);
});
