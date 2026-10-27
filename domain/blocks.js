import { deepFreeze } from '../lib/deep-freeze.js';
import { DEFAULT_SHARED_RULES, DEFAULT_SAMPLE_PROMPTS } from './prompt-defaults.js';
import { DEFAULT_EXPLANATIONS } from './explanation-defaults.js';
import { SAMPLE_TYPES } from './categories.js';

export const SHARED_BLOCK = 'prompt_shared';
export const EXPLANATIONS_BLOCK = 'explanations';

export const sampleBlock = (sampleType) => `prompt_${sampleType}`;

export const BLOCKS = deepFreeze([SHARED_BLOCK, ...SAMPLE_TYPES.map(sampleBlock), EXPLANATIONS_BLOCK]);

export const CODE_VERSIONS = deepFreeze({
  [SHARED_BLOCK]: 'shared_rules_v2',
  [sampleBlock('urine')]: 'urine_color_v2',
  [sampleBlock('stool')]: 'stool_color_v2',
  [EXPLANATIONS_BLOCK]: 'explanations_v3',
});

export function untaggedBlocks(versions = CODE_VERSIONS, blocks = BLOCKS) {
  return blocks.filter((block) => typeof versions[block] !== 'string' || versions[block] === '');
}

const missingTags = untaggedBlocks();
if (missingTags.length > 0) throw new Error(`CODE_VERSIONS has no tag for: ${missingTags.join(', ')}`);

export const BLOCK_LABELS = deepFreeze({
  [SHARED_BLOCK]: 'Shared rules',
  ...Object.fromEntries(
    SAMPLE_TYPES.map((type) => [sampleBlock(type), `${type.charAt(0).toUpperCase()}${type.slice(1)} prompt`]),
  ),
  [EXPLANATIONS_BLOCK]: 'Explanations',
});

export const blockSourceLabel = (source) => (source === 'admin' ? 'Admin edit' : 'Code default');

const DEFAULT_BODIES = deepFreeze({
  [SHARED_BLOCK]: DEFAULT_SHARED_RULES,
  ...Object.fromEntries(SAMPLE_TYPES.map((type) => [sampleBlock(type), DEFAULT_SAMPLE_PROMPTS[type]])),
  [EXPLANATIONS_BLOCK]: DEFAULT_EXPLANATIONS,
});

export const isBlock = (block) => BLOCKS.includes(block);
export const isPromptBlock = (block) => block !== EXPLANATIONS_BLOCK && isBlock(block);

function defaultBody(block) {
  if (!isBlock(block)) throw new Error(`Unknown block: ${block}`);
  return DEFAULT_BODIES[block];
}

export function codeDefault(block) {
  return { version: 0, ref: `code:${CODE_VERSIONS[block]}`, body: structuredClone(defaultBody(block)) };
}
