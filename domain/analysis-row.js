import { sha256Hex } from '../lib/tokens.js';
import { pickExplanations } from './explanations.js';
import { CLASSIFICATION_VERSION } from './categories.js';
import { getHealthTips } from './health-tips.js';

export function buildAnalysisRow({ userId, source, sampleType, result, model, blocks, instructions }) {
  return {
    user_id: userId,
    source,
    sample_type: sampleType,
    classification: result.classification,
    confidence: result.confidence,
    image_quality: result.image_quality,
    sample_detected: result.sample_detected,
    color_description: result.color_description,
    color_intensity: result.color_intensity,
    clarity: result.clarity,
    possible_explanations: pickExplanations(blocks.explanations.body, sampleType, result.classification),
    health_tips: getHealthTips(sampleType, result.classification),
    limiting_factors: result.limiting_factors,
    model_name: model,
    prompt_version: blocks.sample.ref,
    classification_version: CLASSIFICATION_VERSION,
    shared_ref: blocks.shared.ref,
    sample_ref: blocks.sample.ref,
    explanations_ref: blocks.explanations.ref,
    instructions_sha256: sha256Hex(instructions),
  };
}
