import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAnalysisRow } from '../../domain/analysis-row.js';
import { CLASSIFICATION_VERSION } from '../../domain/categories.js';
import { pickExplanations } from '../../domain/explanations.js';
import { getHealthTips } from '../../domain/health-tips.js';
import { sha256Hex } from '../../lib/tokens.js';

const RESULT = {
  classification: 'pale_yellow',
  confidence: 'high',
  image_quality: 'good',
  sample_detected: true,
  color_description: 'Pale yellow liquid.',
  color_intensity: 'mild',
  clarity: 'transparent',
  limiting_factors: [],
};
const EXPLANATIONS_BODY = { urine: { pale_yellow: ['Well hydrated.'] }, general_note: 'Note.' };
const BLOCKS = {
  shared: { ref: 'shared@v2', body: 'shared rules' },
  sample: { ref: 'urine@v3', body: 'urine prompt' },
  explanations: { ref: 'explanations@v1', body: EXPLANATIONS_BODY },
};

test('builds every insert column from the result, the block refs and the instructions', () => {
  const row = buildAnalysisRow({
    userId: 7,
    source: 'queue',
    sampleType: 'urine',
    result: RESULT,
    model: 'gpt-test',
    blocks: BLOCKS,
    instructions: 'the instructions',
  });
  assert.deepEqual(row, {
    user_id: 7,
    source: 'queue',
    sample_type: 'urine',
    ...RESULT,
    possible_explanations: pickExplanations(EXPLANATIONS_BODY, 'urine', 'pale_yellow'),
    health_tips: getHealthTips('urine', 'pale_yellow'),
    model_name: 'gpt-test',
    prompt_version: 'urine@v3',
    classification_version: CLASSIFICATION_VERSION,
    shared_ref: 'shared@v2',
    sample_ref: 'urine@v3',
    explanations_ref: 'explanations@v1',
    instructions_sha256: sha256Hex('the instructions'),
  });
  assert.deepEqual(row.possible_explanations.items, ['Well hydrated.']);
});

test('copies only the known result fields', () => {
  const row = buildAnalysisRow({
    userId: 1,
    source: 'front',
    sampleType: 'urine',
    result: { ...RESULT, extra: 'ignored' },
    model: 'm',
    blocks: BLOCKS,
    instructions: 'x',
  });
  assert.equal(Object.hasOwn(row, 'extra'), false);
});
