import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORIES,
  CLASSIFICATION_VERSION,
  COLOR_INTENSITIES,
  CLARITY_OPTIONS,
  SAMPLE_TYPES,
} from '../../domain/categories.js';
import { DEFAULT_SHARED_RULES, DEFAULT_SAMPLE_PROMPTS } from '../../domain/prompt-defaults.js';
import { DEFAULT_EXPLANATIONS } from '../../domain/explanation-defaults.js';
import { buildInstructions } from '../../domain/instructions.js';
import { buildResultSchema, buildJsonSchema, normalizeResult } from '../../domain/result-schema.js';
import { pickExplanations, validateExplanationsBody, FIXED_DISCLAIMER } from '../../domain/explanations.js';
import { metricsFor } from '../../domain/evaluation.js';
import { promptPairLabel, PROMPT_PAIR_SEPARATOR } from '../../domain/prompt-pairs.js';
import { BLOCKS, CODE_VERSIONS, untaggedBlocks } from '../../domain/blocks.js';
import { sha256Hex } from '../../lib/tokens.js';
import { validResult } from '../helpers/fixtures.js';

function starterGetPrompt(sampleType) {
  const samplePrompt = DEFAULT_SAMPLE_PROMPTS[sampleType];
  if (!samplePrompt) throw new Error('Unsupported sample type.');
  return `${DEFAULT_SHARED_RULES}\n${samplePrompt}\nThe requested sample type is "${sampleType}". Do not switch modes.
Color intensity options: very_faint, mild, moderate, strong, very_strong, unable_to_assess.`;
}

const build = (sampleType) =>
  buildInstructions({ shared: DEFAULT_SHARED_RULES, sample: DEFAULT_SAMPLE_PROMPTS[sampleType], sampleType });

test('urine and stool have different classification enums', () => {
  assert.ok(CATEGORIES.urine.includes('straw_yellow'));
  assert.ok(!CATEGORIES.stool.includes('straw_yellow'));
  assert.ok(CATEGORIES.stool.includes('pale_or_clay_colored'));
  assert.ok(!CATEGORIES.urine.includes('pale_or_clay_colored'));
});

test('classifier prompt matches sample type and version', () => {
  assert.match(build('urine'), /REQUESTED SAMPLE: URINE/);
  assert.match(build('stool'), /REQUESTED SAMPLE: STOOL/);
  assert.deepEqual(CODE_VERSIONS, {
    prompt_shared: 'shared_rules_v2',
    prompt_urine: 'urine_color_v2',
    prompt_stool: 'stool_color_v2',
    explanations: 'explanations_v3',
  });
  assert.equal(CLASSIFICATION_VERSION, '2.0');
});

test('every block has a code version tag; a missing tag is reported', () => {
  assert.deepEqual(untaggedBlocks(), []);
  for (const block of BLOCKS) assert.match(CODE_VERSIONS[block], /^[a-z0-9_]+$/, block);
  assert.deepEqual(untaggedBlocks({ prompt_shared: 'x' }, ['prompt_shared', 'prompt_new']), ['prompt_new']);
  assert.deepEqual(untaggedBlocks({ prompt_shared: '' }, ['prompt_shared']), ['prompt_shared']);
});

test('default instructions are pinned: changing the prompt text needs a CODE_VERSIONS bump', () => {
  assert.equal(sha256Hex(build('urine')), '6f6d8212f011af93b7dc48b7b56dc38cb5c18f494c3123c40e97e681b277f582');
  assert.equal(sha256Hex(build('stool')), '429b9223da7df643482f1b8324e67c9df1b7353f32e5f345bcadfe9a95c9d411');
});

function section(text, heading) {
  const start = text.indexOf(`\n${heading}\n`);
  assert.ok(start >= 0, `missing heading ${heading}`);
  const body = text.slice(start + heading.length + 2);
  const end = body.indexOf('\n\n');
  return end < 0 ? body : body.slice(0, end);
}

const CLARITY_HEADINGS = { urine: 'CLARITY / TRANSPARENCY', stool: 'VISUAL CLARITY / SURFACE APPEARANCE' };

test('the default prompts name exactly the classification values of their sample type', () => {
  for (const type of SAMPLE_TYPES) {
    const listed = section(DEFAULT_SAMPLE_PROMPTS[type], 'ALLOWED CLASSIFICATIONS (use the exact enum value)')
      .split('\n')
      .map((line) => /^- ([a-z_]+):/.exec(line)?.[1]);
    assert.deepEqual(listed, CATEGORIES[type], type);
  }
});

test('the default prompts name every clarity and color intensity value', () => {
  const names = (text, value) => new RegExp(`(^|[^a-z_])${value}([^a-z_]|$)`).test(text);
  for (const type of SAMPLE_TYPES) {
    const clarity = section(DEFAULT_SAMPLE_PROMPTS[type], CLARITY_HEADINGS[type]);
    for (const value of CLARITY_OPTIONS[type]) assert.ok(names(clarity, value), `${type} clarity: ${value}`);
  }
  const intensity = section(DEFAULT_SHARED_RULES, 'COLOR INTENSITY');
  for (const value of COLOR_INTENSITIES) assert.ok(names(intensity, value), `intensity: ${value}`);
});

test('strict JSON schema restricts categories per sample type', () => {
  assert.deepEqual(buildJsonSchema('urine').properties.classification.enum, CATEGORIES.urine);
  assert.deepEqual(buildJsonSchema('stool').properties.classification.enum, CATEGORIES.stool);
  assert.equal(buildJsonSchema('stool').additionalProperties, false);
  assert.deepEqual(buildJsonSchema('urine').properties.color_intensity.enum, COLOR_INTENSITIES);
  assert.deepEqual(buildJsonSchema('stool').properties.clarity.enum, CLARITY_OPTIONS.stool);
});

test('Zod schema accepts correct stool result and rejects urine-only label', () => {
  const result = validResult('stool', {
    classification: 'pale_or_clay_colored',
    confidence: 'moderate',
    color_description: 'The visible sample appears pale.',
    color_intensity: 'mild',
  });
  assert.equal(buildResultSchema('stool').parse(result).classification, 'pale_or_clay_colored');
  assert.throws(() => buildResultSchema('stool').parse({ ...result, classification: 'straw_yellow' }));
  assert.throws(() => buildResultSchema('stool').parse({ ...result, extra: 1 }));
});

test('runtime research prompt includes shared rules and the selected sample instructions', () => {
  const urinePrompt = build('urine');
  const stoolPrompt = build('stool');
  assert.match(urinePrompt, /visual sample-color classification system/i);
  assert.match(urinePrompt, /REQUESTED SAMPLE: URINE/i);
  assert.match(urinePrompt, /nearly_colorless/);
  assert.match(stoolPrompt, /REQUESTED SAMPLE: STOOL/i);
  assert.match(stoolPrompt, /pale_or_clay_colored/);
  assert.doesNotMatch(urinePrompt, /REQUESTED SAMPLE: STOOL/i);
  assert.doesNotMatch(stoolPrompt, /REQUESTED SAMPLE: URINE/i);
  assert.match(urinePrompt, /COLOR INTENSITY/i);
  assert.match(urinePrompt, /transparent, slightly_hazy, cloudy, opaque/i);
  assert.match(stoolPrompt, /mixed_visible_colors/i);
  assert.throws(
    () => buildInstructions({ shared: 'a', sample: 'b', sampleType: 'unknown' }),
    /Unsupported sample type/,
  );
});

test('result schema requires visual intensity and sample-specific clarity', () => {
  const valid = validResult('urine', {
    classification: 'yellow',
    confidence: 'moderate',
    color_description: 'Appears yellow',
  });
  assert.equal(buildResultSchema('urine').parse(valid).clarity, 'transparent');
  assert.throws(() => buildResultSchema('urine').parse({ ...valid, clarity: 'surface_uniform' }));
});

test('possible explanations are static educational context, not generated diagnosis', () => {
  const info = pickExplanations(DEFAULT_EXPLANATIONS, 'stool', 'black_or_very_dark');
  assert.equal(info.source, 'static_general_education');
  assert.ok(info.items.length > 0);
  assert.equal(info.general_note, '');
  assert.match(info.disclaimer, /cannot determine the cause/i);
});

test('buildInstructions with defaults equals starter getPrompt output', () => {
  for (const type of ['urine', 'stool']) {
    assert.equal(build(type), starterGetPrompt(type));
  }
});

test('pickExplanations always includes FIXED_DISCLAIMER', () => {
  const body = { ...DEFAULT_EXPLANATIONS, general_note: '' };
  const info = pickExplanations(body, 'urine', 'amber');
  assert.equal(info.general_note, '');
  assert.equal(info.disclaimer, FIXED_DISCLAIMER);
  assert.match(FIXED_DISCLAIMER, /^An image cannot determine the cause of a sample's appearance\./);
  assert.equal(pickExplanations(DEFAULT_EXPLANATIONS, 'stool', 'nope').disclaimer, FIXED_DISCLAIMER);
  assert.deepEqual(pickExplanations(DEFAULT_EXPLANATIONS, 'stool', 'nope').items, []);
});

test('default explanations body validates', () => {
  assert.deepEqual(validateExplanationsBody(DEFAULT_EXPLANATIONS), { ok: true });
});

test('validateExplanationsBody rejects empty category', () => {
  const body = structuredClone(DEFAULT_EXPLANATIONS);
  body.urine.amber = ['  '];
  const res = validateExplanationsBody(body);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('urine.amber')));
});

test('validateExplanationsBody rejects missing category', () => {
  const body = structuredClone(DEFAULT_EXPLANATIONS);
  delete body.stool.green;
  const res = validateExplanationsBody(body);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('stool.green')));
});

test('validateExplanationsBody rejects unknown category', () => {
  const body = structuredClone(DEFAULT_EXPLANATIONS);
  body.urine.purple = ['x'];
  const res = validateExplanationsBody(body);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('urine.purple')));
});

test('normalizeResult forces inconclusive', () => {
  const input = validResult('urine', {
    sample_detected: false,
    classification: 'yellow',
    color_description: 'x',
    color_intensity: 'mild',
  });
  const out = normalizeResult(input);
  assert.equal(out.classification, 'inconclusive');
  assert.equal(out.confidence, 'low');
  assert.equal(out.image_quality, 'inconclusive');
  assert.equal(input.classification, 'yellow');
  const detected = { ...input, sample_detected: true };
  assert.deepEqual(normalizeResult(detected), detected);
});

test('normalizeResult also fixes an inconclusive reply that claims high confidence or good quality', () => {
  const base = {
    sample_detected: false,
    classification: 'inconclusive',
    color_description: 'x',
    color_intensity: 'unable_to_assess',
    clarity: 'unable_to_assess',
    limiting_factors: [],
  };
  const out = normalizeResult({ ...base, confidence: 'high', image_quality: 'good' });
  assert.equal(out.confidence, 'low');
  assert.equal(out.image_quality, 'inconclusive');
  const ok = { ...base, confidence: 'low', image_quality: 'inconclusive' };
  assert.equal(normalizeResult(ok), ok);
});

test('metricsFor computes accuracy, rates and confusion matrix', () => {
  const rows = [
    { reference_label: 'brown', classification: 'brown' },
    { reference_label: 'brown', classification: 'yellow' },
    { reference_label: 'yellow', classification: 'yellow' },
    { reference_label: null, classification: 'inconclusive' },
  ];
  const m = metricsFor('stool', rows);
  assert.equal(m.total_predictions, 4);
  assert.equal(m.reference_labeled_count, 3);
  assert.equal(m.accuracy, 2 / 3);
  assert.equal(m.inconclusive_rate, 0.25);
  assert.equal(m.coverage, 0.75);
  assert.equal(m.confusion_matrix.brown.yellow, 1);
  const yellow = m.per_class.find((c) => c.label === 'yellow');
  assert.equal(yellow.precision, 0.5);
  assert.equal(yellow.recall, 1);
  const empty = metricsFor('urine', []);
  assert.equal(empty.accuracy, null);
  assert.match(empty.note, /No human reference labels/);
});

test('JSON schema caps limiting_factors and states the text limits the zod schema enforces', () => {
  for (const type of ['urine', 'stool']) {
    const schema = buildJsonSchema(type);
    assert.equal(schema.properties.limiting_factors.maxItems, 10);
    assert.match(schema.properties.color_description.description, /at most 300 characters/);
    assert.match(schema.properties.limiting_factors.items.description, /at most 160 characters/);
    assert.equal(JSON.stringify(schema).includes('maxLength'), false);
  }
  const ok = validResult('urine', {
    classification: 'yellow',
    color_description: 'x'.repeat(300),
    color_intensity: 'mild',
    limiting_factors: Array(10).fill('y'.repeat(160)),
  });
  assert.equal(buildResultSchema('urine').safeParse(ok).success, true);
  assert.equal(buildResultSchema('urine').safeParse({ ...ok, color_description: 'x'.repeat(301) }).success, false);
  assert.equal(buildResultSchema('urine').safeParse({ ...ok, limiting_factors: Array(11).fill('y') }).success, false);
  assert.equal(buildResultSchema('urine').safeParse({ ...ok, limiting_factors: ['y'.repeat(161)] }).success, false);
});

test('metricsFor: accuracy divides by the scored rows, so a stale reference label is skipped, not counted wrong', () => {
  const rows = [
    { reference_label: 'brown', classification: 'brown' },
    { reference_label: 'brown', classification: 'yellow' },
    { reference_label: 'retired_label', classification: 'brown' },
  ];
  const m = metricsFor('stool', rows);
  assert.equal(m.reference_labeled_count, 3);
  assert.equal(m.accuracy, 1 / 2);
  const onlyStale = metricsFor('stool', [{ reference_label: 'retired_label', classification: 'brown' }]);
  assert.equal(onlyStale.reference_labeled_count, 1);
  assert.equal(onlyStale.accuracy, null);
});

test('metricsFor scores any label set it is given and refuses an unknown sample type without one', () => {
  const m = metricsFor(
    'custom',
    [
      { classification: 'a', reference_label: 'a' },
      { classification: 'b', reference_label: 'a' },
    ],
    ['a', 'b'],
  );
  assert.equal(m.sample_type, 'custom');
  assert.equal(m.accuracy, 0.5);
  assert.deepEqual(m.confusion_matrix, { a: { a: 1, b: 1 }, b: { a: 0, b: 0 } });
  assert.throws(() => metricsFor('nope', []), /No labels for sample type: nope/);
});

test('promptPairLabel shows a prompt-version pair as "shared + sample"', () => {
  const pair = ['code:shared_rules_v2', 'admin:v3'].join(PROMPT_PAIR_SEPARATOR);
  assert.equal(promptPairLabel(pair), 'code:shared_rules_v2 + admin:v3');
});
