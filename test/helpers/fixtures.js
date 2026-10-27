import { mock } from 'node:test';
import { MS_PER_HOUR, isoAfter } from '../../lib/time.js';
import { newToken } from '../../lib/tokens.js';
import { createAnalysesRepository } from '../../db/analyses.repository.js';
import { createUsersRepository } from '../../db/users.repository.js';
import { silentLogger } from './constants.js';

export function analysisRow(userId, { sampleType = 'urine', ...overrides } = {}) {
  const stool = sampleType === 'stool';
  return {
    user_id: userId,
    source: 'queue',
    sample_type: sampleType,
    classification: stool ? 'brown' : 'pale_yellow',
    confidence: 'high',
    image_quality: 'good',
    sample_detected: true,
    color_description: 'Pale.',
    color_intensity: 'mild',
    clarity: stool ? 'surface_uniform' : 'transparent',
    possible_explanations: { items: [], general_note: '' },
    limiting_factors: [],
    model_name: 'gpt-test',
    prompt_version: 'v',
    classification_version: '2.0',
    shared_ref: 'code:shared_rules_v2',
    sample_ref: `code:${sampleType}_color_v2`,
    explanations_ref: 'code:explanations_v1',
    instructions_sha256: 'abc',
    ...overrides,
  };
}

export function validResult(sampleType = 'urine', overrides = {}) {
  const stool = sampleType === 'stool';
  return {
    sample_detected: true,
    classification: stool ? 'brown' : 'pale_yellow',
    confidence: 'high',
    color_description: 'A uniform visible color.',
    color_intensity: 'moderate',
    clarity: stool ? 'surface_uniform' : 'transparent',
    image_quality: 'good',
    limiting_factors: [],
    ...overrides,
  };
}

export function insertBareUser(db, { email = 'user@example.com', role = 'user', displayName = email } = {}) {
  return createUsersRepository(db).insert({ email, displayName, passwordHash: 'x', role });
}

export function recordingLogger() {
  const info = [];
  const warn = [];
  const error = [];
  const logger = {
    ...silentLogger,
    info: (message, fields) => info.push([message, fields]),
    warn: (message, fields) => warn.push([message, fields]),
    error: (message, fields) => error.push([message, fields]),
  };
  return { logger, info, warn, error };
}

export const ENV_ADMIN = Object.freeze({ email: 'owner@example.com', password: 'owner long password' });

export function legacyResetLink(context, userId) {
  const token = newToken();
  context.resetTokens.insert({
    userId,
    token,
    createdBy: null,
    expiresAt: isoAfter(context.now(), MS_PER_HOUR),
  });
  return token;
}

export function insertAnalysis(target, userId, overrides) {
  const analyses =
    typeof target.prepare === 'function' ? createAnalysesRepository(target) : (target.context ?? target).analyses;
  return analyses.insert(analysisRow(userId, overrides));
}

export function later() {
  return new Date(Date.now() + 60_000);
}

export function earlier() {
  return new Date(Date.now() - 60_000);
}

export function mockIntervals(t) {
  mock.timers.enable({ apis: ['setInterval'] });
  t.after(() => mock.timers.reset());
}
