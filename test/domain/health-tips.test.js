import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, SAMPLE_TYPES } from '../../domain/categories.js';
import { getHealthTips, urgencyDisplay } from '../../domain/health-tips.js';

const PHOTO = /\bphoto(graph)?s?\b/i;
const URGENT = { urine: ['pink_red', 'brown'], stool: ['red_or_reddish', 'black_or_very_dark'] };
const SOON = { urine: ['orange', 'green_blue'], stool: ['pale_or_clay_colored'] };

test('every category of both sample types has a complete entry with https sources', () => {
  for (const type of SAMPLE_TYPES) {
    for (const c of CATEGORIES[type]) {
      const t = getHealthTips(type, c);
      assert.equal(t.version, 'health_tips_v1');
      assert.ok(t.title && t.tips.length > 0 && t.when_to_seek_care, `${type}/${c}`);
      assert.ok(t.sources.length > 0);
      for (const s of t.sources) {
        assert.ok(s.label);
        assert.match(s.url, /^https:\/\//);
      }
    }
  }
});

test('urgency levels match the spec', () => {
  for (const type of SAMPLE_TYPES) {
    for (const c of CATEGORIES[type]) {
      let expected = 'routine';
      if (URGENT[type].includes(c)) expected = 'urgent';
      else if (SOON[type].includes(c)) expected = 'soon';
      else if (c === 'other' || c === 'inconclusive') expected = 'not_applicable';
      assert.equal(getHealthTips(type, c).urgency, expected, `${type}/${c}`);
    }
  }
});

test('urgent entries say to seek care promptly or urgently', () => {
  for (const type of SAMPLE_TYPES) {
    for (const c of URGENT[type]) {
      assert.match(getHealthTips(type, c).when_to_seek_care, /promptly|urgent|emergency/i, `${type}/${c}`);
    }
  }
});

test('inherited object keys are unknown categories', () => {
  for (const key of ['constructor', 'toString', '__proto__']) {
    assert.throws(() => getHealthTips('urine', key), /Unknown category for health tips/, key);
  }
});

test('an unknown classification throws', () => {
  assert.throws(() => getHealthTips('urine', 'nope'), /Unknown category for health tips/);
});

test('an unknown sample type throws', () => {
  assert.throws(() => getHealthTips('blood', 'brown'), /Unsupported sample type for health tips/);
});

test('the snapshot is a copy', () => {
  const a = getHealthTips('stool', 'brown');
  a.tips.push('x');
  a.sources[0].url = 'x';
  assert.notEqual(getHealthTips('stool', 'brown').tips.at(-1), 'x');
  assert.match(getHealthTips('stool', 'brown').sources[0].url, /^https:/);
});

test('no entry text says photo or photograph', () => {
  for (const type of SAMPLE_TYPES) {
    for (const c of CATEGORIES[type]) {
      const t = getHealthTips(type, c);
      for (const text of [t.title, ...t.tips, t.when_to_seek_care]) assert.doesNotMatch(text, PHOTO, `${type}/${c}`);
    }
  }
});

test('urgencyDisplay: each urgency has its pill text and colors; not_applicable has no pill', () => {
  assert.deepEqual(urgencyDisplay('routine'), {
    pill: { text: 'General guidance', cls: 'urgency-pill-routine' },
    careClass: 'notice-ok',
  });
  assert.deepEqual(urgencyDisplay('soon'), {
    pill: { text: 'Follow up if persistent', cls: 'urgency-pill-soon' },
    careClass: 'notice-warn',
  });
  assert.deepEqual(urgencyDisplay('urgent'), {
    pill: { text: 'Prompt medical attention may be needed', cls: 'urgency-pill-urgent' },
    careClass: 'notice-error',
  });
  assert.deepEqual(urgencyDisplay('not_applicable'), { pill: null, careClass: 'notice-neutral' });
});

test('urgencyDisplay: an unknown or inherited key is neutral with no pill', () => {
  for (const key of ['nope', 'constructor', undefined]) {
    assert.deepEqual(urgencyDisplay(key), { pill: null, careClass: 'notice-neutral' });
  }
});
