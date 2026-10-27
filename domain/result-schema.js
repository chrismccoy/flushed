import { z } from 'zod';
import {
  assertSampleType,
  CATEGORIES,
  COLOR_INTENSITIES,
  CLARITY_OPTIONS,
  CONFIDENCE_LEVELS,
  IMAGE_QUALITIES,
  INCONCLUSIVE,
  LOW_CONFIDENCE,
} from './categories.js';


export const MAX_DESCRIPTION = 300;
export const MAX_LIMITING_FACTORS = 10;
export const MAX_FACTOR_LENGTH = 160;

export function buildResultSchema(sampleType) {
  assertSampleType(sampleType);
  return z.strictObject({
    sample_detected: z.boolean(),
    classification: z.enum(CATEGORIES[sampleType]),
    confidence: z.enum(CONFIDENCE_LEVELS),
    color_description: z.string().min(1).max(MAX_DESCRIPTION),
    color_intensity: z.enum(COLOR_INTENSITIES),
    clarity: z.enum(CLARITY_OPTIONS[sampleType]),
    image_quality: z.enum(IMAGE_QUALITIES),
    limiting_factors: z.array(z.string().max(MAX_FACTOR_LENGTH)).max(MAX_LIMITING_FACTORS),
  });
}

export function buildJsonSchema(sampleType) {
  assertSampleType(sampleType);
  const properties = {
    sample_detected: { type: 'boolean' },
    classification: { type: 'string', enum: CATEGORIES[sampleType] },
    confidence: { type: 'string', enum: CONFIDENCE_LEVELS },
    color_description: {
      type: 'string',
      description: `Brief, strictly visual description of the sample's colour, at most ${MAX_DESCRIPTION} characters.`,
    },
    color_intensity: { type: 'string', enum: COLOR_INTENSITIES },
    clarity: { type: 'string', enum: CLARITY_OPTIONS[sampleType] },
    image_quality: { type: 'string', enum: IMAGE_QUALITIES },
    limiting_factors: {
      type: 'array',
      maxItems: MAX_LIMITING_FACTORS,
      description: `At most ${MAX_LIMITING_FACTORS} short image limitations; an empty array when none apply.`,
      items: { type: 'string', description: `One limitation, at most ${MAX_FACTOR_LENGTH} characters.` },
    },
  };
  return {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

export function truncateResultText(parsed) {
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed;
  const cut = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : value);
  const result = { ...parsed };
  if ('color_description' in result) result.color_description = cut(result.color_description, MAX_DESCRIPTION);
  if (Array.isArray(result.limiting_factors)) {
    result.limiting_factors = result.limiting_factors.map((factor) => cut(factor, MAX_FACTOR_LENGTH));
  }
  return result;
}

export function normalizeResult(parsed) {
  if (parsed.sample_detected) return parsed;
  const forced = { classification: INCONCLUSIVE, confidence: LOW_CONFIDENCE, image_quality: INCONCLUSIVE };
  const consistent = Object.entries(forced).every(([key, value]) => parsed[key] === value);
  return consistent ? parsed : { ...parsed, ...forced };
}
